export function freeMapUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps?q=${lat},${lng}`;
}

export function openFreeMap(lat: number, lng: number): void {
  window.open(freeMapUrl(lat, lng), '_blank', 'noopener,noreferrer');
}
