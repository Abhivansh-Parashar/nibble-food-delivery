const KEY = "nibble:favourites";

function read() {
  try {
    const value = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export function isFavorite(id) {
  return read().includes(id);
}

export function toggleFavorite(id) {
  const current = read();
  const next = current.includes(id) ? current.filter((value) => value !== id) : [...current, id];
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage can be unavailable in private browsing; favourites stay in memory for the session.
  }
  return next.includes(id);
}
