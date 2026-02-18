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
- Enviar mensajes de texto - El bot repetirá lo que le envíes

## Estructura del Proyecto

```
telegram-bot/
├── src/
│   └── index.ts          # Código principal del bot
├── dist/                 # Código compilado (generado)
├── package.json          # Dependencias del proyecto
├── tsconfig.json         # Configuración de TypeScript
├── .env.example          # Variables de entorno (plantilla)
├── .gitignore            # Archivos a ignorar en git
└── README.md             # Este archivo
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
