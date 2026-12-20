// ponytail: avatar lives in this browser only; move to the account record if it should follow the user across devices.
const key = (email: string) => `keyfold.avatar.${email}`;
const EVENT = 'keyfold-avatar';

export const getAvatar = (email: string) => localStorage.getItem(key(email));
export const onAvatarChange = (fn: () => void) => {
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
};

export function removeAvatar(email: string) {
  localStorage.removeItem(key(email));
  window.dispatchEvent(new Event(EVENT));
}

export async function setAvatarFromFile(email: string, file: File | undefined) {
  if (!file) return;
  // Crop to a small square so the data URL stays well inside localStorage limits.
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return;
  const size = 96;
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  canvas.getContext('2d')?.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  localStorage.setItem(key(email), canvas.toDataURL('image/png'));
  window.dispatchEvent(new Event(EVENT));
}
