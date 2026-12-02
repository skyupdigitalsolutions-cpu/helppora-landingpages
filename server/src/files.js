// Uploaded documents: checks every upload (type, content, name), then stores it through fileStorage.js.

const TYPES = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  csv: 'text/csv', txt: 'text/plain', mp4: 'video/mp4', mov: 'video/quicktime',
};
export const ALLOWED_EXTENSIONS = Object.keys(TYPES);
const startsWith = (buf, bytes, at = 0) => bytes.every((b, i) => buf[at + i] === b);

// The file's own first bytes must match its extension (so a renamed program cannot pass as a PDF).
function signatureMatches(ext, b) {
  if (ext === 'pdf') return startsWith(b, [0x25, 0x50, 0x44, 0x46, 0x2d]);
  if (ext === 'png') return startsWith(b, [0x89, 0x50, 0x4e, 0x47]);
  if (ext === 'jpg' || ext === 'jpeg') return startsWith(b, [0xff, 0xd8, 0xff]);
  if (ext === 'gif') return startsWith(b, [0x47, 0x49, 0x46, 0x38]);
  if (ext === 'webp') return startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8);
  if (['docx', 'xlsx', 'pptx'].includes(ext)) return startsWith(b, [0x50, 0x4b, 0x03, 0x04]);
  if (['doc', 'xls', 'ppt'].includes(ext)) return startsWith(b, [0xd0, 0xcf, 0x11, 0xe0]);
  if (ext === 'mp4' || ext === 'mov') return startsWith(b, [0x66, 0x74, 0x79, 0x70], 4) || startsWith(b, [0x6d, 0x6f, 0x6f, 0x76], 4) || startsWith(b, [0x6d, 0x64, 0x61, 0x74], 4) || startsWith(b, [0x77, 0x69, 0x64, 0x65], 4);
  if (ext === 'csv' || ext === 'txt') return !b.subarray(0, 8000).includes(0);
  return false;
}

export function sanitizeName(name) {
  const base = String(name || 'file').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f"'<>:*?|]/g, '').replace(/^\.+/, '').trim().slice(0, 120);
  return base || 'file';
}
export const sanitizeCategory = (c) => String(c || '').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 40) || 'General';

export function checkUpload(file) {
  if (!file?.buffer?.length) return { error: 'The file is empty.' };
  const name = sanitizeName(file.originalname);
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (!TYPES[ext]) return { error: `"${name}": this file type is not allowed. Allowed: ${ALLOWED_EXTENSIONS.join(', ')}.` };
  if (!signatureMatches(ext, file.buffer)) return { error: `"${name}": the file content does not match its .${ext} type.` };
  return { name, mime: TYPES[ext] };
}

export async function saveFile(repo, storages, file, { category, user }) {
  const checked = checkUpload(file);
  if (checked.error) throw new Error(checked.error);
  const where = storages.current;
  const meta = await repo.insertFile({ name: checked.name, category: sanitizeCategory(category), mime: checked.mime, size: file.buffer.length, uploadedBy: user.email, storage: where.kind });
  try {
    await where.put(meta.id, file.buffer, checked.mime);
  } catch (e) {
    await repo.deleteFileRow(meta.id); // never leave a file row without its bytes
    throw new Error(`"${checked.name}" could not be stored: ${e.message}`);
  }
  return meta;
}

export const listFiles = (repo, opts) => repo.listFiles(opts);
export const listCategories = (repo) => repo.fileCategories();
export const getFile = (repo, id) => repo.getFile(id);
export const readFile = (repo, storages, file) => (storages[file.storage] || storages.database).get(file.id);
export async function deleteFile(repo, storages, file) {
  await (storages[file.storage] || storages.database).remove(file.id);
  await repo.deleteFileRow(file.id);
}
export const fileStats = (repo) => repo.fileStats();
