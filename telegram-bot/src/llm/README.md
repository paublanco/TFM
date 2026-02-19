# LLM Support

Infraestructura para soporte de múltiples proveedores de Language Learning Models (LLM).

## Estructura

- **LLM.ts**: Clase abstracta que define la interfaz para todos los proveedores LLM
- **Gemini.ts**: Implementación concreta para Google Gemini API
- **GeminiProject.ts**: Extensión de Gemini con funcionalidad específica para proyectos (contexto de usuarios)

## Uso

### Arquitectura

El sistema sigue esta arquitectura:

```
ChatBot → Project → GeminiProject (extends Gemini → extends LLM)
```

- **ChatBot**: Gestiona la comunicación con Telegram y delega mensajes a Project
- **Project**: Representa un grupo/chat y gestiona el estado (usuarios activos, persistencia)
- **GeminiProject**: Proporciona funcionalidad LLM con contexto específico del proyecto

Cada `Project` tiene su propia instancia de `GeminiProject`, que a su vez extiende `Gemini` para proporcionar funcionalidad adicional relacionada con el contexto del proyecto.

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

Cada instancia de `Project` automáticamente inicializa el LLM si encuentra la clave API de Gemini. Los proyectos se crean automáticamente cuando el bot recibe mensajes de un chat:

```typescript
// El bot crea y gestiona proyectos automáticamente
const bot = new ChatBot(token);
await bot.launch();

// Los proyectos se obtienen por chatId
const project = await Project.getProject(chatId);
const llm = project.getLLM();
```

### Usar el LLM

Hay dos formas principales de usar el LLM:

#### 1. Uso directo (para preguntas simples):

```typescript
const project = await Project.getProject(chatId);
const llm = project.getLLM();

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

#### 2. Uso con contexto de proyecto (recomendado):

```typescript
const project = await Project.getProject(chatId);
const llm = project.getLLM();

if (llm) {
  try {
    // El método askProject es usado internamente por Project
    // cuando el bot recibe una mención en un grupo.
    // Este método incluye automáticamente información de los usuarios activos
    // del proyecto en el contexto de la pregunta.
    
    // Para uso directo, puedes usar el método ask():
    const response = await llm.ask('¿Cuál es el propósito de este proyecto?');
    console.log('Respuesta:', response.content);
  } catch (error) {
    console.error('Error:', error);
  }
}
```

> **Nota**: El método `askProject(prompt, users)` es usado internamente por la clase `Project` 
> cuando el bot es mencionado en un grupo. Este método combina automáticamente el prompt del usuario 
> con la información de los usuarios activos del proyecto para proporcionar respuestas contextualizadas.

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
