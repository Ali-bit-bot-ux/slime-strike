/** Байты в строку для JSON и обратно. */
export const bytesToText = (bytes: Uint8Array): string => {
  let raw = ''
  for (let i = 0; i < bytes.length; i += 4096) raw += String.fromCharCode(...bytes.subarray(i, i + 4096))
  return btoa(raw)
}

export const textToBytes = (text: string): Uint8Array | null => {
  try {
    return Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
  } catch {
    return null
  }
}
