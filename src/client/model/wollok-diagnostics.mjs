export function testDiagnostic(name, detail) {
  const qualifiedName = typeof name === 'string' ? name : '';
  const shortName = qualifiedName.match(/(?:^|\.)"([^"]+)"$/)?.[1] ?? qualifiedName;
  let value = detail;
  if (typeof value === 'string' && /^[\[{]/.test(value.trimStart())) {
    try { value = JSON.parse(value); } catch { /* Existing reports may contain plain text. */ }
  }
  const lines = (Array.isArray(value) ? value :
    typeof value === 'string' ? value.split('\n') :
    [value?.message, ...(typeof value?.stack === 'string' ? value.stack.split('\n') : [])])
    .filter(line => typeof line === 'string' && line.trim()).map(line => line.trim());
  const first = lines[0]?.replace(/^(?:(?:wollok\.lang\.)?\w*Error:\s*)+/, '');
  const location = lines.map(line => line.match(/\[([^\]]+\.w(?:test|lk|pgm):\d+(?::\d+)?)\]/)?.[1])
    .find(Boolean);
  const abstractClass = first?.match(/^(.+) is an abstract class, you cannot generate instances\s*\.?$/);
  return {
    name: shortName,
    message: abstractClass ? `No se puede crear una instancia de ${abstractClass[1]} porque es una clase abstracta.`
      : first || 'Wollok no informó el detalle de este test.',
    location,
    trace: lines.slice(1).filter(line => line !== lines[0] && (!location || !line.includes(`[${location}]`))),
  };
}
