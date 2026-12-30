export class SchemaError extends Error {
  constructor(message) { super(message); this.name = 'SchemaError'; }
}

const names = ['D级 极易', 'C级 易', 'B级 中', 'A级 难', 'S级 极难'];

export function difficultyFromCode(value) {
  if (value == null) return { name: null, code: null };
  if (!((typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 4)
    || (typeof value === 'string' && /^[0-4]$/.test(value)))) throw new SchemaError('难度代码未知');
  return { name: names[Number(value)], code: String(value) };
}
