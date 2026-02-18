# LLM Support

Infraestructura para soporte de múltiples proveedores de Language Learning Models (LLM).

## Estructura

- **LLM.ts**: Clase abstracta que define la interfaz para todos los proveedores LLM
- **Gemini.ts**: Implementación concreta para Google Gemini API

## Uso

### Configuración

1. Instala las dependencias necesarias para Gemini:
```bash
npm install @google/generative-ai
```

2. Configura las variables de entorno en tu archivo `.env`:
```env
GEMINI_API_KEY=your-api-key-here
GEMINI_MODEL=gemini-pro
```

### Inicialización

El ChatBot automáticamente inicializa el LLM si encuentra la clave API de Gemini:

```typescript
const bot = new ChatBot(token, 'Tu prompt del sistema aquí');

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

- **Prompt del sistema configurable**: Se establece en la inicialización
- **Combinación de prompts**: El prompt del usuario se combina con el prompt del sistema
- **Conteo de tokens**: Mantiene un registro de los tokens totales utilizados
- **Logging automático**: Registra el uso de tokens a nivel DEBUG en cada solicitud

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

1. Crea una nueva clase que extienda `LLM`
2. Implementa el método abstracto `ask(prompt: string)`
3. Actualiza los tokens en `this.totalTokensUsed`
4. Registra información de tokens usando el logger

Ejemplo:
```typescript
export class NuevoProveedor extends LLM {
  async ask(prompt: string): Promise<ILLMResponse> {
    // Tu implementación
    const inputTokens = 0;
    const outputTokens = 0;
    const totalTokens = inputTokens + outputTokens;
    
    this.totalTokensUsed += totalTokens;
    
    logger.debug('API call completed', {
      inputTokens,
      outputTokens,
      totalTokens,
      totalTokensUsed: this.totalTokensUsed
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
