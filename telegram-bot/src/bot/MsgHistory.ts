import Database from 'better-sqlite3';
import { mkdirSync } from 'fs';
import * as path from 'path';
import { env } from '../config/environment';
import { logger } from '../config/logger';

export interface MessageRecord {
  chat_id: number;
  msg_id: number;
  from: number;
  text: string | null;
  msg_timestamp: number;
  reply_to_id: number | null;
}

type MessageRow = {
  chat_id: number;
  msg_id: number;
  from: number;
  text: string | null;
  msg_timestamp: number;
  reply_to_id: number | null;
};

type TableInfoRow = {
  name: string;
};

export class MsgHistory {
  private readonly db: Database.Database;
  private readonly insertMessageStatement: Database.Statement;
  private readonly selectMessageStatement: Database.Statement;

  constructor(dbPath: string = path.join(env.DATA_DIR, 'messages.sqlite')) {
    mkdirSync(path.dirname(dbPath), { recursive: true });

    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS Messages (
        chat_id INTEGER NOT NULL,
        msg_id INTEGER NOT NULL,
        "from" INTEGER NOT NULL,
        text TEXT,
        msg_timestamp INTEGER,
        reply_to_id INTEGER,
        PRIMARY KEY (chat_id, msg_id),
        FOREIGN KEY (chat_id, reply_to_id) REFERENCES Messages(chat_id, msg_id)
      )
    `);

    const tableInfo = this.db.prepare('PRAGMA table_info(Messages)').all() as TableInfoRow[];
    const hasTimestamp = tableInfo.some(column => column.name === 'msg_timestamp');
    if (!hasTimestamp) {
      this.db.exec('ALTER TABLE Messages ADD COLUMN msg_timestamp INTEGER');
      this.db.exec("UPDATE Messages SET msg_timestamp = CAST(strftime('%s','now') AS INTEGER) WHERE msg_timestamp IS NULL");
    }

    this.db.exec(`
      DROP VIEW IF EXISTS MessageThreadView
    `);

    this.db.exec(`
      DROP VIEW IF EXISTS LastMessageConversationView
    `);

    this.db.exec(`
      CREATE VIEW MessageThreadView AS
      WITH RECURSIVE chain (
        chat_id,
        root_msg_id,
        msg_id,
        from_id,
        text,
        msg_timestamp,
        reply_to_id,
        depth
      ) AS (
        SELECT
          m.chat_id,
          m.msg_id AS root_msg_id,
          m.msg_id,
          m."from" AS from_id,
          m.text,
          m.msg_timestamp,
          m.reply_to_id,
          0 AS depth
        FROM Messages m

        UNION ALL

        SELECT
          c.chat_id,
          c.root_msg_id,
          p.msg_id,
          p."from" AS from_id,
          p.text,
          p.msg_timestamp,
          p.reply_to_id,
          c.depth + 1
        FROM chain c
        JOIN Messages p
          ON p.chat_id = c.chat_id
         AND p.msg_id = c.reply_to_id
      )
      SELECT
        chat_id,
        root_msg_id,
        msg_id,
        from_id,
        text,
        msg_timestamp,
        reply_to_id,
        depth
      FROM chain
    `);

    this.db.exec(`
      CREATE VIEW LastMessageConversationView AS
      WITH RECURSIVE
      last_message AS (
        SELECT chat_id, msg_id
        FROM Messages
        ORDER BY rowid DESC
        LIMIT 1
      ),
      chain (
        chat_id,
        msg_id,
        from_id,
        text,
        msg_timestamp,
        reply_to_id,
        depth
      ) AS (
        SELECT
          m.chat_id,
          m.msg_id,
          m."from" AS from_id,
          m.text,
          m.msg_timestamp,
          m.reply_to_id,
          0 AS depth
        FROM Messages m
        JOIN last_message lm
          ON lm.chat_id = m.chat_id
         AND lm.msg_id = m.msg_id

        UNION ALL

        SELECT
          p.chat_id,
          p.msg_id,
          p."from" AS from_id,
          p.text,
          p.msg_timestamp,
          p.reply_to_id,
          c.depth + 1
        FROM chain c
        JOIN Messages p
          ON p.chat_id = c.chat_id
         AND p.msg_id = c.reply_to_id
      )
      SELECT
        chat_id,
        msg_id,
        from_id,
        text,
        msg_timestamp,
        reply_to_id,
        depth
      FROM chain
    `);

    this.insertMessageStatement = this.db.prepare(`
      INSERT OR IGNORE INTO Messages (chat_id, msg_id, "from", text, msg_timestamp, reply_to_id)
      VALUES (@chat_id, @msg_id, @from, @text, @msg_timestamp, @reply_to_id)
    `);

    this.selectMessageStatement = this.db.prepare(`
      SELECT
        chat_id,
        msg_id,
        "from" AS "from",
        text,
        msg_timestamp,
        reply_to_id
      FROM Messages
      WHERE chat_id = ? AND msg_id = ?
    `);

    logger.info('Message history database initialized', { dbPath });
  }

  addMessage(message: MessageRecord): void {
    this.insertMessageStatement.run(message);
  }

  getMessage(chatId: number, msgId: number): MessageRecord | null {
    const row = this.selectMessageStatement.get(chatId, msgId) as MessageRow | undefined;
    if (!row) {
      return null;
    }

    return {
      chat_id: row.chat_id,
      msg_id: row.msg_id,
      from: row.from,
      text: row.text,
      msg_timestamp: row.msg_timestamp,
      reply_to_id: row.reply_to_id
    };
  }

  getMessageWithAncestors(chatId: number, msgId: number): MessageRecord[] {
    const chain: MessageRecord[] = [];
    const visited = new Set<number>();

    let currentMessageId: number | null = msgId;

    while (currentMessageId !== null) {
      if (visited.has(currentMessageId)) {
        logger.warn('Cycle detected while reading message ancestors', { chatId, msgId, currentMessageId });
        break;
      }

      visited.add(currentMessageId);

      const row = this.selectMessageStatement.get(chatId, currentMessageId) as MessageRow | undefined;
      if (!row) {
        break;
      }

      chain.push({
        chat_id: row.chat_id,
        msg_id: row.msg_id,
        from: row.from,
        text: row.text,
        msg_timestamp: row.msg_timestamp,
        reply_to_id: row.reply_to_id
      });

      currentMessageId = row.reply_to_id;
    }

    return chain.reverse();
  }

  close(): void {
    this.db.close();
  }
}
