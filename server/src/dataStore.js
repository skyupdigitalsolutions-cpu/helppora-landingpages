// Where the Express server keeps bookings: Supabase when SUPABASE_URL and SUPABASE_SERVICE_KEY are set,
// otherwise a local file (server/data/bookings.json, fine for your own computer only).
import { saveBooking as saveToFile, listBookings, fileStore } from './store.js';
import * as supabase from './supabase.js';
import { flattenBooking } from './adminView.js';

export function getDataStore(env = process.env) {
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY) {
    return {
      name: 'Supabase',
      save: (booking) => supabase.saveRow(env, flattenBooking(booking)),
      list: () => supabase.listRows(env),
      find: (m) => supabase.findRow(env, m),
      update: (m, f, o) => supabase.updateRow(env, m, f, o),
    };
  }
  return {
    name: 'local file',
    save: async (booking) => saveToFile(booking),
    list: async () => listBookings().map(flattenBooking),
    find: fileStore.find,
    update: fileStore.update,
  };
}
