import * as fs from 'fs/promises';
import * as path from 'path';
import { randomUUID } from 'crypto';

interface OldProjectUserData {
  id: number;
  username?: string;
  first_name: string;
  last_name?: string;
  last_seen: string;
}

interface OldProjectData {
  id: number;
  users: Array<OldProjectUserData>;
}

interface NewProjectUserData {
  uuid: string;
  registered: string;
  last_seen: string;
  telegram: {
    id: number;
    username?: string;
    first_name: string;
    last_name?: string;
  };
  trello: {
    id?: string;
  };
}

interface NewProjectData {
  id: number;
  users: Array<NewProjectUserData>;
}

async function migrateProjectFile(filePath: string): Promise<void> {
  console.log(`Processing: ${filePath}`);
  
  try {
    const content = await fs.readFile(filePath, 'utf-8');
    const oldData: OldProjectData = JSON.parse(content);
    
    // Check if already migrated (has new structure)
    if (oldData.users.length > 0) {
      const firstUser = oldData.users[0] as any;
      if (firstUser.uuid && firstUser.telegram) {
        console.log(`  ✓ Already migrated, skipping`);
        return;
      }
    }
    
    const newData: NewProjectData = {
      id: oldData.id,
      users: oldData.users.map((user: OldProjectUserData) => ({
        uuid: randomUUID(),
        registered: user.last_seen, // Use last_seen as registered date for existing users
        last_seen: user.last_seen,
        telegram: {
          id: user.id,
          username: user.username,
          first_name: user.first_name,
          last_name: user.last_name
        },
        trello: {
          id: undefined
        }
      }))
    };
    
    // Create backup
    const backupPath = filePath + '.backup';
    await fs.copyFile(filePath, backupPath);
    console.log(`  ✓ Backup created: ${backupPath}`);
    
    // Write migrated data
    await fs.writeFile(filePath, JSON.stringify(newData, null, 2), 'utf-8');
    console.log(`  ✓ Migrated ${newData.users.length} users`);
    
  } catch (error) {
    console.error(`  ✗ Error processing file:`, error);
    throw error;
  }
}

async function migrateAllProjects(): Promise<void> {
  const dataDir = path.join(__dirname, '../../data');
  
  try {
    const files = await fs.readdir(dataDir);
    const projectFiles = files.filter(f => f.startsWith('project--') && f.endsWith('.json'));
    
    console.log(`\n🔄 Starting migration of ${projectFiles.length} project file(s)...\n`);
    
    for (const file of projectFiles) {
      const filePath = path.join(dataDir, file);
      await migrateProjectFile(filePath);
    }
    
    console.log(`\n✅ Migration completed successfully!\n`);
    
  } catch (error) {
    console.error('\n❌ Migration failed:', error);
    process.exit(1);
  }
}

// Run migration
migrateAllProjects();
