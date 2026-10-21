// Social handles: whatever a seller pastes (a full link, @name or name) becomes the bare name.
/** "@adasbeads", "instagram.com/adasbeads/" or "adasbeads" -> "adasbeads". */
export function cleanHandle(input: string): string {
  return input.trim().replace(/^(https?:\/\/)?(www\.)?[a-z0-9.-]+\.(com|net|org|ng)\//i, '').replace(/^add\//i, '').replace(/^@/, '').replace(/[/?#].*$/, '').slice(0, 60);
}
