// Picks where bookings are kept: Supabase if its secrets are set, otherwise a D1 database, otherwise nowhere.
import * as supabase from '../server/src/supabase.js';
import * as d1 from './db.js';

export function getStore(env) {
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY) {
    return {
      name: 'Supabase',
      save: (row) => supabase.saveRow(env, row),
      list: () => supabase.listRows(env),
      find: (m) => supabase.findRow(env, m),
      update: (m, f, o) => supabase.updateRow(env, m, f, o),
    };
  }
  if (env.DB) {
    return {
      name: 'D1',
      save: (row) => d1.saveRow(env.DB, row),
      list: () => d1.listRows(env.DB),
      find: (m) => d1.findRow(env.DB, m),
      update: (m, f, o) => d1.updateRow(env.DB, m, f, o),
    };
  }
  return null;
}
