// Metadata is a candidate for a read, never proof that R2 holds the object.
export const usableMediaKey = key => typeof key === 'string' && !!key.trim() && key === key.trim() &&
  !key.includes(':') && !/^(?:private-docs\/|\/\/)/i.test(key);
export const hasMediaFile = row => usableMediaKey(row?.r2_key) && !/^private-docs\//i.test(row.thumb_key?.trim() ?? '');
export const storedPhotos = media => media.filter(m => m.kind === 'photo' && hasMediaFile(m));
