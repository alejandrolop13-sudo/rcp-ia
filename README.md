# Teleasistencia RCP con IA (grupo 4: videollamada con IA)

Prototipo para **entorno de simulación con maniquí** (Laerdal QCPR). No es un producto sanitario y no debe usarse con pacientes reales.

Una operadora virtual atiende la "videollamada": ve al reanimador por la cámara del móvil, le guía por voz según el algoritmo de Soporte Vital Básico (ERC 2025) y corrige la calidad de las compresiones en tiempo real. Cada sesión genera un registro exportable para la investigación.

**Abrir la app:** https://alejandrolop13-sudo.github.io/rcp-ia/ (móvil u ordenador, sin instalar nada). Cada cambio en `main` se publica solo.

## Qué hace

| Fase | Qué dice la operadora | Qué analiza la IA |
| --- | --- | --- |
| Preparación (investigador) | Nada | Encuadre, calibración con el maniquí, centro del pecho |
| Consciencia | "¿Se encuentra bien? ¿Responde?" | Si estimula los hombros (verificador visual) |
| Respiración | Apertura de vía aérea frente-mentón y ver-oír-sentir ≤ 10 s | Si hace la maniobra y acerca la cara (verificador visual) |
| Compresiones | Instrucciones de manos, metrónomo a 110/min, correcciones y refuerzo | Frecuencia, profundidad, manos, brazos, hombros, descompresión, pausas |
| Ventilaciones (modo 30:2) | Dos ventilaciones cada 30 compresiones | Vuelta a las compresiones |
| DEA | Instrucciones de uso y seguridad | Reanudación |

La interacción con el reanimador es solo por voz: basta con contestar "sí" o "no" a cada pregunta ("¿Responde?", "¿Respira normal?"), o frases como "no respira" o "ha llegado el desfibrilador". La operadora hace preguntas cortas, las repite como mucho una vez y, si sigue sin respuesta, actúa como indica el ERC ante la duda (lo deja registrado). Los botones de respaldo quedan ocultos para el investigador.

**Voz natural incluida:** las 30 frases vienen pregeneradas con Kokoro (TTS neuronal libre, licencia Apache 2.0, voz española "ef_dora") en `public/voice/`, así que suenan igual en cualquier dispositivo. Si cambias el texto de una frase, regenera los audios con `scripts/generate-voice.py` (instrucciones dentro); mientras tanto esa frase usa la voz del dispositivo.

**Voz grabada (opcional):** en "Voz grabada de la operadora" una persona graba las 30 frases una vez; desde entonces la app usa esas grabaciones en lugar de la voz sintética, iguales para todos los participantes. Las grabaciones se pueden exportar e importar para usarlas en otro dispositivo. Sin grabaciones, la app elige la voz más natural del dispositivo (en Edge, las voces "Natural").

## Cómo se mide

- **Pose en el dispositivo** con MediaPipe Pose Landmarker (el vídeo no sale del móvil).
- **Frecuencia**: puntos bajos de la oscilación vertical de las muñecas, con histéresis; media móvil de 5 compresiones.
- **Profundidad**: recorrido vertical de las muñecas convertido a cm con la **calibración del maniquí** (altura del torso, suelo a esternón, medida con cinta e introducida en la configuración). Sin calibrar, usa el antebrazo del reanimador como regla aproximada.
- **Manos**: distancia de las muñecas al centro del pecho marcado en pantalla (≤ ~12 cm).
- **Brazos rectos**: ángulo del codo ≥ 155°. **Hombros encima**: desplazamiento horizontal hombros-manos.
- **Descompresión**: vuelta de las muñecas a la línea base entre compresiones.
- **Verificador visual** (opcional): Claude analiza 2-3 fotogramas cada 2,5 s, solo en las fases de valoración. Requiere el servidor con credenciales de Anthropic.

Todos los umbrales están en `src/config.ts`. La profundidad por vídeo es la métrica que más necesita validarse frente al QCPR.

## Puesta en marcha

Requisitos: Node.js 20 o superior.

```bash
npm install          # copia el WASM de MediaPipe y descarga el modelo de pose a public/
npm run build
npm start            # http://localhost:8787
```

Verificador visual (opcional): antes de `npm start`, inicia sesión con `ant auth login` o define `ANTHROPIC_API_KEY`. Sin credenciales la app funciona igual y el verificador aparece como "no disponible". El modelo se cambia con `RCP_MODEL` (por defecto `claude-opus-5-5`).

### Usarla desde el móvil

La cámara del navegador solo funciona en HTTPS o en `localhost`. Para abrirla desde el móvil en la misma Wi‑Fi:

```bash
npm run server       # terminal 1: API del verificador
npm run dev:https    # terminal 2: https://<IP-del-ordenador>:5173
```

Acepta el aviso del certificado local en el móvil. Se recomienda Chrome en Android o Safari en iPhone, con el volumen alto.

## Protocolo sugerido por sesión

1. La altura del torso del QCPR (suelo a esternón) viene puesta a 19,5 cm; con 5–6 cm de compresión el pecho baja a unos 13,5–14,5 cm del suelo. Cámbiala si usas otro maniquí.
2. Apoya el móvil en el suelo, en lateral al maniquí, a 1–2 m, con el torso del maniquí y el reanimador de perfil en el encuadre.
3. En "Preparación": **Calibrar** (toca el suelo bajo el pecho y luego lo alto del pecho) y **Marcar** el centro del pecho.
   Alternativas de escala con las medidas del maniquí del estudio: **Por longitud** (lo alto de la cabeza → base del torso, 74 cm) y **Por ancho** (lateral del tórax a la altura de la axila → esternón, 20 cm). Usa la medida que se vea más entera y menos inclinada en la imagen; la de altura suele ser la mejor en vista lateral.
4. Sincroniza el reloj del ordenador del QCPR y el del móvil (hora automática de red) para alinear los registros.
5. Pulsa **Empezar llamada**. Al terminar, pulsa **Terminar** y exporta.

## Datos exportados

- `…_compresiones.csv`: una fila por compresión, con `t_ms` desde el inicio, `timestamp_iso` absoluto, frecuencia instantánea, profundidad estimada y postura. Pensado para emparejar compresión a compresión con el QCPR (análisis de Bland-Altman).
- `…_eventos.csv`: fases, respuestas (voz o botón), correcciones dadas, observaciones del verificador, calibración.
- `….json`: la sesión completa.
- Desde "Sesiones guardadas": resumen de todas las sesiones en un CSV (una fila por participante), con tiempos hasta valorar consciencia, reconocer la parada y primera compresión, % de compresiones en rango, fracción de compresión, pausas y correcciones.

Las sesiones se guardan en el navegador (localStorage). Exporta con regularidad. El vídeo no se graba.

## Estructura

```
src/config.ts                 Umbrales clínicos y técnicos
src/cpr/compressionAnalyzer.ts Métricas de compresión a partir de la pose
src/cpr/blsEngine.ts          Algoritmo SVB determinista, correcciones y frases
src/audio/                    Voz, metrónomo y reconocimiento de voz
src/vision/                   MediaPipe y verificador visual
src/log/sessionLog.ts         Registro, resumen y exportación
src/ui/                       Pantallas y operadora virtual animada
server/index.ts               API del verificador visual y servidor de la app
```

Pruebas: `npm test` (analizador con señales sintéticas y motor SVB).

## Limitaciones conocidas

- La profundidad estimada por vídeo 2D depende del encuadre lateral y de la calibración; hay que validarla frente al QCPR antes de usarla como resultado.
- El reconocimiento de voz depende del navegador y del ruido ambiente; los botones permanecen como respaldo.
- La voz sintética depende de las voces en español instaladas en el dispositivo.
