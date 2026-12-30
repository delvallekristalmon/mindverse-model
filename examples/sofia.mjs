// One student, two turns: what the model concludes from how she answers, not only from what she answers.
// Run: npm run example
import { calibrate } from '../src/world.mjs';
import { sofia } from '../src/simulate.mjs';

const ex = sofia(calibrate());
const pct = (x) => `${(100 * x).toFixed(0)}%`;

console.log('Turn 1. "A pizza is cut into 8 slices. How many slices are 3/4 of the pizza?"');
console.log('Sofía: "Um... four? Eh... no, six?"   (right answer, long pause, fillers, rising pitch)');
console.log(`  confidence from her voice: ${ex.turn1.conf.toFixed(2)}   pupil load: ${ex.turn1.loadZ.toFixed(2)} SD above her baseline`);
console.log(`  evidence per channel: ${Object.entries(ex.turn1.parts).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ')}`);
console.log(`  P(knows the skill): MindVerse ${pct(ex.turn1.post)}  vs  correctness-only tutor ${pct(ex.correctOnlyAfterTurn1)}`);
console.log('  -> not yet mastered: explain again, in another format (visual).\n');
console.log('Turn 2. "3/4 of 12 cookies?"');
console.log('Sofía: "Nine, because 12 in four groups is 3 each, and three groups is 9."');
console.log(`  confidence: ${ex.turn2.conf.toFixed(2)}   P(knows the skill): ${pct(ex.turn2.post)}  -> mastered, move on.`);
