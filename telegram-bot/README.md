# Telegram Bot con TypeScript

Un bot de Telegram simple construido con TypeScript y Telegraf.

## Requisitos

- Node.js (v16 o superior)
- npm o yarn
- Un token de bot de Telegram (obtén uno en [@BotFather](https://t.me/botfather))

## Instalación

1. Instala las dependencias:

```bash
npm install
```

2. Crea un archivo `.env` basado en `.env.example`:

```bash
cp .env.example .env
```

3. Añade tu token de Telegram en `.env`:

```
TELEGRAM_BOT_TOKEN=tu_token_aqui
```

## Variables d'Entorn

El bot utilitza les següents variables d'entorn:

- `TELEGRAM_BOT_TOKEN` (obligatori): Token del bot de Telegram
- `LOG_LEVEL` (opcional): Nivell de logging (debug, info, warn, error). Per defecte: info
- `NODE_ENV` (opcional): Entorn d'execució (development, production, test). Per defecte: development

### Desenvolupament

Per veure tots els logs durant el desenvolupament:

```bash
LOG_LEVEL=debug npm run dev
```

### Producció

En producció, usa nivell info o warn per reduir el soroll:

```bash
LOG_LEVEL=info npm start
```

## Uso

### Modo desarrollo (con ts-node):

```bash
npm run dev
```

### Compilar TypeScript:

```bash
npm run build
```

### Ejecutar desde dist:

```bash
npm start
```

### Modo watch (recompila automáticamente):

```bash
npm run watch
```

## Comandos del Bot

- `/start` - Iniciar el bot
- `/help` - Ver comandos disponibles
- `/echo <texto>` - Repetir el texto enviado
- `/count` - Contar miembros totales del grupo (requiere permisos de administrador)
- `/admins` - Listar administradores del grupo
- `/active` - Listar usuarios activos rastreados
- Enviar mensajes de texto - El bot repetirá lo que le envíes (solo en chats privados)

## Estructura del Proyecto

```
telegram-bot/
├── src/
│   ├── config/
│   │   ├── environment.ts    # Validación de variables de entorno con Zod
│   │   └── logger.ts         # Configuración de Winston logger
│   └── index.ts              # Código principal del bot
├── dist/                     # Código compilado (generado)
├── package.json              # Dependencias del proyecto
├── tsconfig.json             # Configuración de TypeScript
├── .env.example              # Variables de entorno (plantilla)
├── .gitignore                # Archivos a ignorar en git
└── README.md                 # Este archivo
```

## Próximos Pasos

Puedes extender el bot añadiendo:

- Más comandos
- Handlers para otros tipos de mensajes (fotos, documentos, etc.)
- Base de datos para persistencia
- Middleware para validación
- Inline buttons y teclados personalizados

## Recursos

- [Documentación de Telegraf](https://telegraf.js.org/)
- [Documentación de Telegram Bot API](https://core.telegram.org/bots/api)
