import { zipSync, strToU8 } from 'fflate'

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

export function downloadExport({ filename, files }) {
  if (files.length === 1) {
    downloadBlob(new Blob([files[0].content], { type: 'text/markdown;charset=utf-8' }), filename)
    return
  }
  const entries = {}
  for (const f of files) entries[f.path] = strToU8(f.content)
  downloadBlob(new Blob([zipSync(entries)], { type: 'application/zip' }), filename)
}
