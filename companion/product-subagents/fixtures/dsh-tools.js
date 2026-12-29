// Scope the host-only dependency to the isolated tool tests.
export function resolve(specifier, context, next) {
  if (specifier !== '@deepseek-ai/dsh-tools') return next(specifier, context)
  return { url: 'data:text/javascript,export const defineTool = t => t', shortCircuit: true }
}
