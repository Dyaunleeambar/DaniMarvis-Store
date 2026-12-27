export function normalizeProviderNameKey(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function sanitizeFolderName(name) {
  return String(name || '')
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|$/g, '');
}

export function normalizeProviderFolderKey(name) {
  return sanitizeFolderName(name).toLowerCase();
}
