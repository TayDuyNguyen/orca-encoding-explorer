const variablePattern = /<([\p{L}\p{N}_][\p{L}\p{M}\p{N}_ -]*?)>/gu

export function promptVariables(template: string): string[] {
  return [...new Set(Array.from(template.matchAll(variablePattern), (match) => match[1]))]
}

export function substitutePromptVariables(template: string, values: ReadonlyMap<string, string>): string {
  return template.replace(variablePattern, (token, name: string) => values.get(name) ?? token)
}
