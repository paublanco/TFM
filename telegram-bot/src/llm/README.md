# LLM Support

Infraestructura para soporte de múltiples proveedores de Language Learning Models (LLM).

## Estructura

- **LLM.ts**: Clase base que delega en un proveedor (`LLMProvider`)
- **Gemini.ts**: Implementación concreta de `LLMProvider` para Google Gemini API
- **Claude.ts**: Implementación concreta de `LLMProvider` para Anthropic Claude API
- **ProviderRegistry.ts**: `LLMProviderRegistry` decide qué proveedor (Gemini o Claude) usa cada agente, con un proveedor por defecto y excepciones por agente
- **ConfigAgent.ts**: LLM con contexto de proyecto (usa un proveedor intercambiable)

## Uso

### Configuración

1. Instala las dependencias necesarias:
```bash
npm install @google/generative-ai @anthropic-ai/sdk
```

2. Configura las variables de entorno en tu archivo `.env`:
```env
GEMINI_API_KEY=your-api-key-here
GEMINI_MODEL=gemini-pro
CLAUDE_API_KEY=your-api-key-here
CLAUDE_MODEL=claude-sonnet-5
LLM_PROVIDER=gemini
```

### Selección de proveedor por agente

`llmProviderRegistry` es una instancia única compartida por toda la app. Por defecto todos los agentes usan `LLM_PROVIDER`; se pueden registrar excepciones por agente:

```typescript
import { llmProviderRegistry } from './llm';

llmProviderRegistry.setException('github', 'claude'); // el GitHubAgent usará Claude
llmProviderRegistry.removeException('github');          // vuelve a usar el proveedor por defecto

// Obtener la instancia concreta de un proveedor (compartida/cacheada), ignorando
// la configuración de excepciones/por defecto:
const claude = llmProviderRegistry.getProvider('claude');
```

**Importante — esto NO es "en caliente" para proyectos/chats ya cargados.** Cada `Project` resuelve el proveedor de sus 8 agentes una única vez, en su constructor, y las instancias de `Project` se cachean en memoria para siempre (`Project.projectsById`) una vez cargadas (al arrancar, vía `Project.initialize()`, o de forma perezosa en el primer mensaje de un chat). Llamar a `setException`/`removeException` cambia qué proveedor recibirán los `Project` que se construyan **a partir de ese momento**, pero no tiene ningún efecto sobre chats cuyo `Project` ya estaba cacheado — ese chat seguirá usando el proveedor que se resolvió cuando se construyó, indefinidamente, hasta que el proceso se reinicie. Para que un cambio de excepción afecte a un chat concreto, hoy por hoy hace falta reiniciar el proceso.

### Inicialización

El ChatBot automáticamente inicializa el LLM si encuentra la clave API de Gemini:

```typescript
const bot = new ChatBot(token);

// Opcional: obtener la instancia del LLM
const llm = bot.getLLM();
```

### Usar el LLM

```typescript
const bot = new ChatBot(token);
const llm = bot.getLLM();

if (llm) {
  try {
    const response = await llm.ask('¿Hola, cómo estás?');
    console.log('Respuesta:', response.content);
    console.log('Tokens usados:', response.totalTokens);
    console.log('Tokens totales:', llm.getTotalTokensUsed());
  } catch (error) {
    console.error('Error:', error);
  }
}
```

## Características

### Base (clase LLM)

- **Proveedor intercambiable**: Delegación mediante `LLMProvider`
- **Prompt del sistema configurable**: Se establece en la inicialización
- **Conteo de tokens**: Mantiene un registro de los tokens totales utilizados
- **Cambio en caliente**: Permite reemplazar el proveedor con `setProvider`

### Gemini

- Integración con Google Generative AI API
- Extrae información de uso de tokens de las respuestas
- Manejo de errores robusto
- Placeholder cuando la API no está configurada

## Logging

Cada llamada al LLM registra:
- Tokens de entrada (input tokens)
- Tokens de salida (output tokens)
- Total de tokens en esta llamada
- Total de tokens acumulados

Ejemplo de log:
```
DEBUG: Gemini API response received {
  inputTokens: 45,
  outputTokens: 120,
  callTotalTokens: 165,
  totalTokensUsed: 165
}
```

## Extensión para nuevos proveedores

Para agregar un nuevo proveedor LLM:

1. Crea una nueva clase que implemente `LLMProvider`
2. Implementa el método `ask(prompt: string, systemPrompt: string)`
3. Devuelve `ILLMResponse` con los tokens de la llamada
4. Registra información de tokens usando el logger

Ejemplo:
```typescript
export class NuevoProveedor implements LLMProvider {
  async ask(prompt: string, systemPrompt: string): Promise<ILLMResponse> {
    // Tu implementación
    const inputTokens = 0;
    const outputTokens = 0;
    const totalTokens = inputTokens + outputTokens;

    logger.debug('API call completed', {
      inputTokens,
      outputTokens,
      totalTokens
    });

    return {
      content: 'respuesta',
      inputTokens,
      outputTokens,
      totalTokens
    };
  }
}
```

## Estado actual

- ✅ Interfaz LLM completa
- ✅ Clase Gemini con estructura
- ✅ Integración en ChatBot
- ✅ Configuración ambiental
- ⏳ Implementación API Gemini (requiere @google/generative-ai instalado)
