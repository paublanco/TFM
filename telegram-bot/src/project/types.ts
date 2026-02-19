/**
 * Interface for the projects index file (projects.json)
 * Contains the list of all known project IDs
 */
export interface ProjectsIndex {
  projects: Array<{ id: number }>;
}

/**
 * Interface for individual project data file (project-<id>.json)
 * Contains the project configuration and tracked users
 */
export interface ProjectData {
  id: number;
  users: Array<ProjectUserData>;
}

/**
 * Interface for user data stored in JSON files (with ISO date strings)
 */
export interface ProjectUserData {
  uuid: string;
  registered: string; // ISO date string
  last_seen: string; // ISO date string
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

/**
 * Interface for user data in memory (with Date objects)
 */
export interface UserData {
  uuid: string;
  registered: Date;
  last_seen: Date;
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
