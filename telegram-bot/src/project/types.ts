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
  users: Array<UserData>;
}

/**
 * Interface for user data
 */
export interface UserData {
  id: number;
  username?: string;
  first_name: string;
  last_name?: string;
  last_seen: Date;
}
