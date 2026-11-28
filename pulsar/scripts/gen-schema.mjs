// Генерирует src/schema.js из schema.sql (Worker не может импортировать .sql в тестах Node).
import { readFileSync, writeFileSync } from 'node:fs';
const sql = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
writeFileSync(new URL('../src/schema.js', import.meta.url), `// Автоматически сгенерировано из schema.sql — не редактировать вручную.\nexport const SCHEMA_SQL = ${JSON.stringify(sql)};\n`);
console.log('schema.js updated');
