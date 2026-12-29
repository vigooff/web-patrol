// toDataURL bekerja langsung. toBlob di Chrome/WebView bisa menunggu HP "menganggur"
// (beberapa detik kalau preview kamera masih berjalan).
export function kanvasKeJpeg(kanvas: HTMLCanvasElement): Blob {
  const data = atob(kanvas.toDataURL('image/jpeg', 0.8).split(',')[1]);
  return new Blob([Uint8Array.from(data, (c) => c.charCodeAt(0))], { type: 'image/jpeg' });
}
