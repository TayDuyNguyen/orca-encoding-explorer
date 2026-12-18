const variablePattern = /<([\p{L}\p{N}_][\p{L}\p{M}\p{N}_ -]*?)>/gu

/** Returns the distinct variable names used in the template, in order of first use. */
export function promptVariables(template: string): string[] {
  return [...new Set(Array.from(template.matchAll(variablePattern), (match) => match[1]))]
}

/** Replaces each variable with its value; unknown ones are left as written. */
export function substitutePromptVariables(template: string, values: ReadonlyMap<string, string>): string {
  return template.replace(variablePattern, (token, name: string) => values.get(name) ?? token)
}
