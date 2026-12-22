// @huggingface/transformers de mentira para os testes da linha de IA (tests/ia-dorme.js)
export const env = {};
export async function pipeline() {
  globalThis.__cargas = (globalThis.__cargas || 0) + 1;
  const f = async (t) => ({ data: new Float32Array([String(t).length, globalThis.__cargas]) });
  f.dispose = async () => {};
  return f;
}
