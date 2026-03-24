import * as fs from 'fs/promises';
import * as path from 'path';
import { env } from '../config/environment';
import { logger } from '../config/logger';
import { ProjectsIndex, ProjectData, ProjectUserData } from './types';

export class PersistenceService {
  private static dataDir: string = env.DATA_DIR;
  private static projectsIndexFile = 'projects.json';

  private static normalizeProjectData(projectData: ProjectData): ProjectData {
    return {
      ...projectData,
      users: projectData.users.map(user => {
        const legacyUser = user as ProjectUserData & { sprintAvailability?: number };
        const normalizedAvailability = legacyUser.sprint_availability ?? legacyUser.sprintAvailability;
        const { sprintAvailability: _legacyField, ...restUser } = legacyUser;

        return normalizedAvailability === undefined
          ? restUser
          : {
            ...restUser,
            sprint_availability: normalizedAvailability
          };
      })
    };
  }

  private static async writeFileAtomic(filePath: string, contents: string): Promise<void> {
    const dir = path.dirname(filePath);
    const tempFilePath = path.join(dir, `${path.basename(filePath)}.${process.pid}.tmp`);

    await fs.writeFile(tempFilePath, contents, 'utf-8');
    await fs.rename(tempFilePath, filePath);
  }

  /**
   * Initialize the persistence service
   * Creates the data directory if it doesn't exist
   */
  static async initialize(): Promise<void> {
    try {
      await fs.mkdir(this.dataDir, { recursive: true });
      logger.info('Persistence service initialized', { dataDir: this.dataDir });
    } catch (error) {
      logger.error('Failed to create data directory', {
        error: error instanceof Error ? error.message : String(error),
        dataDir: this.dataDir
      });
      throw error;
    }
  }

  /**
   * Load the projects index
   * Returns empty array if file doesn't exist
   */
  static async loadProjectsIndex(): Promise<ProjectsIndex> {
    const filePath = path.join(this.dataDir, this.projectsIndexFile);
    
    try {
      const data = await fs.readFile(filePath, 'utf-8');
      const index: ProjectsIndex = JSON.parse(data);
      logger.debug('Loaded projects index', { count: index.projects.length });
      return index;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        logger.info('Projects index not found, creating new one');
        const newIndex: ProjectsIndex = { projects: [] };
        await this.saveProjectsIndex(newIndex);
        return newIndex;
      }
      
      logger.error('Failed to load projects index', {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  /**
   * Save the projects index
   */
  static async saveProjectsIndex(index: ProjectsIndex): Promise<void> {
    const filePath = path.join(this.dataDir, this.projectsIndexFile);
    
    try {
      await this.writeFileAtomic(filePath, JSON.stringify(index, null, 2));
      logger.debug('Saved projects index', { count: index.projects.length });
    } catch (error) {
      logger.error('Failed to save projects index', {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  /**
   * Get the file path for a project data file
   */
  private static getProjectFilePath(projectId: number): string {
    return path.join(this.dataDir, `project-${projectId}.json`);
  }

  /**
   * Load a project's data
   * Returns null if file doesn't exist
   */
  static async loadProjectData(projectId: number): Promise<ProjectData | null> {
    const filePath = this.getProjectFilePath(projectId);
    
    // TODO: validate structure of loaded data
    try {
      const data = await fs.readFile(filePath, 'utf-8');
      const projectData = this.normalizeProjectData(JSON.parse(data) as ProjectData);
      logger.debug('Loaded project data', { projectId, userCount: projectData.users.length });
      return projectData;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        logger.debug('Project data file not found', { projectId });
        return null;
      }
      
      logger.error('Failed to load project data', {
        error: error instanceof Error ? error.message : String(error),
        projectId
      });
      throw error;
    }
  }

  /**
   * Save a project's data
   */
  // TODO: Prevent race conditions when multiple updates happen in quick succession (e.g. by queuing saves or using file locks)
  static async saveProjectData(projectData: ProjectData): Promise<void> {
    const filePath = this.getProjectFilePath(projectData.id);
    const normalizedProjectData = this.normalizeProjectData(projectData);
    
    try {
      await this.writeFileAtomic(filePath, JSON.stringify(normalizedProjectData, null, 2));
      logger.debug('Saved project data', { 
        projectId: normalizedProjectData.id, 
        userCount: normalizedProjectData.users.length 
      });
    } catch (error) {
      logger.error('Failed to save project data', {
        error: error instanceof Error ? error.message : String(error),
        projectId: normalizedProjectData.id
      });
      throw error;
    }
  }

  /**
   * Add a project to the index if it doesn't exist
   */
  static async addProjectToIndex(projectId: number): Promise<void> {
    const index = await this.loadProjectsIndex();
    
    if (!index.projects.find(p => p.id === projectId)) {
      index.projects.push({ id: projectId });
      await this.saveProjectsIndex(index);
      logger.info('Added project to index', { projectId });
    }
  }
}
