import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'

import { isNativeMobile } from './platform'

function saveWebBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? '').split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error ?? new Error('Unable to read file'))
    reader.readAsDataURL(blob)
  })
}

async function shareNative(data: string, filename: string, encoding?: Encoding) {
  // Omitting encoding writes decoded base64 bytes on native (Capacitor Filesystem).
  const saved = await Filesystem.writeFile({
    path: filename,
    data,
    directory: Directory.Cache,
    ...(encoding ? { encoding } : {}),
  })
  await Share.share({ title: filename, url: saved.uri })
}

export async function downloadText(
  content: string,
  filename: string,
  mime = 'text/plain',
): Promise<void> {
  try {
    if (isNativeMobile()) {
      await shareNative(content, filename, Encoding.UTF8)
      return
    }
    saveWebBlob(new Blob([content], { type: `${mime};charset=utf-8` }), filename)
  } catch {
    // Sharing can be cancelled by the user on Android; ignore.
  }
}

export async function downloadBlob(blob: Blob, filename: string): Promise<void> {
  try {
    if (isNativeMobile()) {
      await shareNative(await blobToBase64(blob), filename)
      return
    }
    saveWebBlob(blob, filename)
  } catch {
    // Sharing can be cancelled by the user on Android; ignore.
  }
}
