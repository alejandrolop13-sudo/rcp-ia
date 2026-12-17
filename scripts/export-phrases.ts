// Exporta el catálogo de frases de la operadora a JSON (para generar los audios).
import { writeFileSync } from 'node:fs';
import { PHRASES } from '../src/cpr/blsEngine';
writeFileSync(process.argv[2] ?? 'phrases.json', JSON.stringify(PHRASES, null, 2));
console.log(`${PHRASES.length} frases`);
