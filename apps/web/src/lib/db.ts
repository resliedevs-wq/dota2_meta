import 'server-only';
import { createDb, type Db } from '@dm/db';

// One pool per server process (survives Next dev hot reloads). Created on first use, so
// `next build` works without a database.
const g = globalThis as unknown as { __db?: Db };
const instance = () => (g.__db ??= createDb(process.env.DATABASE_URL, { max: 5 }));

export const db = new Proxy({} as Db, {
  get(_target, prop) {
    const inst = instance();
    const value = Reflect.get(inst, prop, inst);
    return typeof value === 'function' ? value.bind(inst) : value;
  },
});
