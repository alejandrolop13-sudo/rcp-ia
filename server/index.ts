/**
 * Servidor mínimo:
 *  - POST /api/verify: verificador visual con Claude (solo fases de valoración).
 *  - Sirve la app compilada (dist/) en producción.
 * Credenciales: `ant auth login` o la variable ANTHROPIC_API_KEY.
 */
import Anthropic from '@anthropic-ai/sdk';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT ?? 8787);
const MODEL = process.env.RCP_MODEL ?? 'claude-opus-5-5';

let client: Anthropic | null = null;
try {
  client = new Anthropic();
} catch {
  console.warn('[verificador] Sin credenciales de Anthropic: el verificador visual queda desactivado.');
}

const SCHEMA = {
  type: 'object',
  properties: {
    stimulating: { type: 'boolean', description: 'El reanimador toca, sacude o estimula los hombros de la víctima.' },
    headTilt: { type: 'boolean', description: 'El reanimador hace la maniobra frente-mentón (mano en la frente, dedos bajo la barbilla, cabeza hacia atrás).' },
    lookListenFeel: { type: 'boolean', description: 'El reanimador acerca su cara a la boca/nariz de la víctima mirando hacia el pecho.' },
    note: { type: 'string', description: 'Una frase breve en español con lo que se ve.' },
  },
  required: ['stimulating', 'headTilt', 'lookListenFeel', 'note'],
  additionalProperties: false,
} as const;

const SYSTEM = `Eres el verificador visual de un simulador de RCP asistida por vídeo, usado con un maniquí de entrenamiento.
Recibes 2-3 fotogramas consecutivos (unos segundos) de una cámara apoyada en el suelo que ve de lado a un reanimador y al maniquí.
Indica solo lo que se ve con claridad en las imágenes; si dudas, responde false. No des consejos.`;

const PHASE_HINT: Record<string, string> = {
  responsiveness: 'Fase: valoración de la consciencia. Interesa sobre todo si estimula los hombros.',
  airway_breathing: 'Fase: apertura de vía aérea y valoración de la respiración. Interesa la maniobra frente-mentón y si acerca la cara para ver-oír-sentir.',
};

const app = express();
app.use(express.json({ limit: '8mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, verifier: client != null, model: MODEL });
});

app.post('/api/verify', async (req, res) => {
  if (!client) return res.status(503).json({ error: 'verifier_unavailable' });
  const { phase, frames } = req.body as { phase?: string; frames?: string[] };
  if (!phase || !PHASE_HINT[phase] || !Array.isArray(frames) || frames.length === 0 || frames.length > 4) {
    return res.status(400).json({ error: 'bad_request' });
  }
  try {
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 1024,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      system: SYSTEM,
      messages: [
        {
          role: 'user',
          content: [
            ...frames.map((data) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data } })),
            { type: 'text' as const, text: `${PHASE_HINT[phase]} Fotogramas en orden temporal.` },
          ],
        },
      ],
    });
    if (response.stop_reason === 'refusal') return res.status(422).json({ error: 'refusal' });
    const text = response.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    return res.json(JSON.parse(text));
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return res.status(429).json({ error: 'rate_limited' });
    if (err instanceof Anthropic.AuthenticationError) return res.status(503).json({ error: 'auth' });
    if (err instanceof Anthropic.APIError) return res.status(502).json({ error: 'api_error', status: err.status });
    if (err instanceof SyntaxError) return res.status(502).json({ error: 'bad_model_output' });
    if (err instanceof Anthropic.AnthropicError) {
      // Normalmente, credenciales no configuradas: el cliente desactiva el verificador
      console.warn('[verificador]', err.message);
      return res.status(503).json({ error: 'verifier_unavailable' });
    }
    console.error(err);
    return res.status(500).json({ error: 'internal' });
  }
});

// App compilada
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
app.use(express.static(dist));
app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));

app.listen(PORT, () => console.log(`RCP-IA servidor en http://localhost:${PORT} (modelo ${MODEL})`));
