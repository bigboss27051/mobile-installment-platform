function randomSuffix(): string {
  return Math.random().toString(36).slice(2, 6);
}

/** Build a compact branch code for register-owner (API still requires branchCode). */
export function buildBranchCode(branchName: string, suffix = randomSuffix()): string {
  const slug = branchName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 16);
  const base = slug.length >= 2 ? slug : 'br';
  return `${base}-${suffix}`.slice(0, 24);
}
