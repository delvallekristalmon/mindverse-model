// A short fractions lesson: 4 skills, each with check questions and the same idea explained three ways.
// Each check asks for a number and, ideally, why ("say the answer and how you got it").

export const SKILLS = [
  { id: 'shape', name: { en: 'A fraction of a shape', es: 'Fracción de una figura' },
    items: [[8, 3, 4], [4, 1, 2], [6, 2, 3], [12, 3, 4], [10, 2, 5], [8, 1, 4]].map(([n, a, b]) => ({
      q: { en: `A pizza is cut into ${n} slices. How many slices are ${a}/${b} of the pizza?`, es: `Una pizza está cortada en ${n} rebanadas. ¿Cuántas rebanadas son ${a}/${b} de la pizza?` },
      answer: (n / b) * a, draw: { kind: 'pie', n, a, b } })),
    example: { n: 6, a: 2, b: 3 },
    keywords: ['group', 'groups', 'each', 'divide', 'split', 'times', 'share', 'grupo', 'grupos', 'cada', 'divid', 'entre', 'parte', 'veces', 'repart'] },
  { id: 'qty', name: { en: 'A fraction of a quantity', es: 'Fracción de una cantidad' },
    items: [[12, 3, 4], [9, 2, 3], [14, 1, 2], [20, 1, 5], [20, 3, 4], [10, 3, 5]].map(([n, a, b]) => ({
      q: { en: `What is ${a}/${b} of ${n} cookies?`, es: `¿Cuánto es ${a}/${b} de ${n} galletas?` },
      answer: (n / b) * a, draw: { kind: 'dots', n, a, b } })),
    example: { n: 15, a: 2, b: 3 },
    keywords: ['group', 'groups', 'each', 'divide', 'split', 'times', 'grupo', 'grupos', 'cada', 'divid', 'entre', 'veces', 'por'] },
  { id: 'equiv', name: { en: 'Equivalent fractions', es: 'Fracciones equivalentes' },
    items: [[1, 2, 8], [2, 3, 9], [3, 4, 12], [2, 5, 10], [3, 5, 15], [1, 3, 6]].map(([a, b, d]) => ({
      q: { en: `${a}/${b} is the same as how many parts out of ${d}?`, es: `${a}/${b} es igual a ¿cuántas partes de ${d}?` },
      answer: (a * d) / b, draw: { kind: 'bars', a, b, d } })),
    example: { a: 1, b: 3, d: 6 },
    keywords: ['times', 'multiply', 'same', 'both', 'equal', 'double', 'twice', 'veces', 'multiplic', 'igual', 'mismo', 'ambos', 'doble'] },
  { id: 'add', name: { en: 'Adding fractions with the same bottom', es: 'Sumar fracciones con el mismo denominador' },
    items: [[1, 3, 8], [2, 2, 5], [1, 4, 6], [3, 4, 10], [2, 5, 9], [1, 1, 4]].map(([a, b, d]) => ({
      q: { en: `${a}/${d} plus ${b}/${d} is how many parts out of ${d}?`, es: `${a}/${d} más ${b}/${d} es ¿cuántas partes de ${d}?` },
      answer: a + b, draw: { kind: 'add', a, b, d } })),
    example: { a: 2, b: 3, d: 7 },
    keywords: ['add', 'top', 'same', 'bottom', 'plus', 'sum', 'together', 'suma', 'sumo', 'mas', 'más', 'arriba', 'abajo', 'igual', 'junt'] },
];

// ---------------------------------------------------------------- explanations: the same idea in three formats
// verbal: a short spoken story; visual: a drawing; hands-on: the student builds it by tapping
export function explanation(skill, arm, lang) {
  const e = skill.example, L = (en, es) => (lang === 'es' ? es : en);
  if (skill.id === 'shape' || skill.id === 'qty') {
    const thing = skill.id === 'shape' ? L('slices', 'rebanadas') : L('cookies', 'galletas');
    const per = e.n / e.b;
    if (arm === 'verbal') return { say: L(
      `Think of ${e.n} ${thing} shared fairly among ${e.b} friends. Each friend gets ${per}. The bottom number, ${e.b}, tells you how many equal groups to make. The top number, ${e.a}, tells you how many of those groups you take. ${e.a} groups of ${per} is ${per * e.a}. So ${e.a}/${e.b} of ${e.n} is ${per * e.a}.`,
      `Imagina ${e.n} ${thing} repartidas en partes iguales entre ${e.b} amigos. A cada uno le tocan ${per}. El número de abajo, ${e.b}, dice cuántos grupos iguales hacer. El de arriba, ${e.a}, dice cuántos grupos tomas. ${e.a} grupos de ${per} son ${per * e.a}. Entonces ${e.a}/${e.b} de ${e.n} es ${per * e.a}.`) };
    if (arm === 'visual') return { draw: { kind: skill.id === 'shape' ? 'pie' : 'dots', n: e.n, a: e.a, b: e.b, groups: true },
      caption: L(`${e.n} split into ${e.b} equal groups of ${per}. Take ${e.a} groups: ${per * e.a}.`, `${e.n} en ${e.b} grupos iguales de ${per}. Toma ${e.a} grupos: ${per * e.a}.`) };
    return { task: { kind: skill.id === 'shape' ? 'pie' : 'dots', n: e.n, target: per * e.a },
      prompt: L(`Make ${e.b} equal groups in your head, then tap ${e.a}/${e.b} of these ${e.n} ${thing}.`, `Haz ${e.b} grupos iguales en tu mente y toca ${e.a}/${e.b} de estas ${e.n} ${thing}.`) };
  }
  if (skill.id === 'equiv') {
    const k = e.d / e.b;
    if (arm === 'verbal') return { say: L(
      `If you cut every piece of a cake into ${k} smaller pieces, you have ${k} times as many pieces, but the same amount of cake. ${e.a}/${e.b} becomes ${e.a * k}/${e.d}: multiply the top and the bottom by the same number, ${k}.`,
      `Si cortas cada pedazo de un pastel en ${k} pedazos más chicos, tienes ${k} veces más pedazos, pero la misma cantidad de pastel. ${e.a}/${e.b} se vuelve ${e.a * k}/${e.d}: multiplica arriba y abajo por el mismo número, ${k}.`) };
    if (arm === 'visual') return { draw: { kind: 'bars', a: e.a, b: e.b, d: e.d },
      caption: L(`Same length shaded: ${e.a}/${e.b} = ${e.a * k}/${e.d}. Each piece was cut into ${k}.`, `Misma parte sombreada: ${e.a}/${e.b} = ${e.a * k}/${e.d}. Cada pedazo se cortó en ${k}.`) };
    return { task: { kind: 'bar', n: e.d, target: e.a * k, ref: { a: e.a, b: e.b } },
      prompt: L(`Shade the bottom bar until it covers the same length as ${e.a}/${e.b} on top.`, `Sombrea la barra de abajo hasta cubrir lo mismo que ${e.a}/${e.b} arriba.`) };
  }
  // add
  if (arm === 'verbal') return { say: L(
    `If a chocolate bar has ${e.d} squares and you eat ${e.a}, then ${e.b} more, you ate ${e.a + e.b} squares. The bottom number stays the same, because the size of the pieces didn't change. Add only the tops: ${e.a}/${e.d} plus ${e.b}/${e.d} is ${e.a + e.b}/${e.d}.`,
    `Si una barra de chocolate tiene ${e.d} cuadritos y te comes ${e.a}, y luego ${e.b} más, te comiste ${e.a + e.b}. El número de abajo se queda igual, porque el tamaño de los pedazos no cambió. Suma solo los de arriba: ${e.a}/${e.d} más ${e.b}/${e.d} es ${e.a + e.b}/${e.d}.`) };
  if (arm === 'visual') return { draw: { kind: 'add', a: e.a, b: e.b, d: e.d },
    caption: L(`${e.a} parts, then ${e.b} more, on the same ${e.d}-part bar: ${e.a + e.b}/${e.d}.`, `${e.a} partes y luego ${e.b} más, en la misma barra de ${e.d}: ${e.a + e.b}/${e.d}.`) };
  return { task: { kind: 'bar', n: e.d, target: e.a + e.b },
    prompt: L(`Tap ${e.a} parts, then ${e.b} more. How many out of ${e.d} are shaded?`, `Toca ${e.a} partes y luego ${e.b} más. ¿Cuántas de ${e.d} quedan sombreadas?`) };
}

// ---------------------------------------------------------------- reading the answer
const WORDS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  cero: 0, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12,
  trece: 13, catorce: 14, quince: 15, dieciseis: 16, dieciséis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20,
};
const FILLERS = /\b(um+|uh+|hm+|mm+|eh+|er+|ah+|este|esteee|pues|like)\b/gi;
const REPAIRS = /\b(no,? wait|wait|i mean|actually|no espera|espera|digo|perdón|perdon|o sea)\b/gi;

// every number the student said, in order; the last one is the answer (so "four... no, six" answers 6)
export function readAnswer(text, skill) {
  const t = text.toLowerCase().replace(/\d+\/\d+/g, ' ');     // ignore fractions they repeat back
  const nums = [];
  for (const tok of t.match(/\d+|[a-záéíóúñ]+/g) ?? []) { if (/^\d+$/.test(tok)) nums.push(+tok); else if (tok in WORDS) nums.push(WORDS[tok]); }
  const words = (t.match(/[a-záéíóúñ]+/g) ?? []);
  const fillers = (text.match(FILLERS) ?? []).length;
  const repairs = (text.match(REPAIRS) ?? []).length;
  const selfCorr = Math.max(repairs, Math.max(0, nums.length - 1));
  // explanation match (v0): reference words of the skill's reasoning, a stand-in for embedding similarity.
  // No explanation (just a number) is missing evidence, not bad evidence: sem = null.
  const nonNum = words.filter((w) => !(w in WORDS) && !/^(um+|uh+|hm+|mm+|eh+|er+|ah+|este+|pues|like|no|wait)$/i.test(w));
  const hits = skill.keywords.filter((k) => words.some((w) => w.startsWith(k))).length;
  const sem = nonNum.length > 2 ? [0.45, 0.6, 0.72, 0.85][Math.min(hits, 3)] : null;
  return { answer: nums.length ? nums[nums.length - 1] : null, nums, fillers, selfCorr, sem, words: words.length };
}
