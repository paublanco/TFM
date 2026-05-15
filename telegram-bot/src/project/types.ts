/**
 * Interface for the projects index file (projects.json)
 * Contains the list of all known project IDs
 */
export interface ProjectsIndex {
  projects: Array<{ id: number }>;
}

export type ProjectPhase = 'config' | 'planning' | 'execution';

/**
 * Interface for individual project data file (project-<id>.json)
 * Contains the project configuration and tracked users
 */
export interface ProjectData {
  id: number;
  statement?: string;
  trelloBoard?: string;
  githubRepository?: string;
  githubLastCommitSha?: string;
  maxSprints?: number;
  daysPerSprint?: number;
  pointsPerDay?: number;
  currentSprint?: number;
  currentDayInSprint?: number;
  phase?: ProjectPhase;
  users: Array<ProjectUserData>;
}

/**
 * Interface for user data stored in JSON files (with ISO date strings)
 */
export interface ProjectUserData {
  uuid: string;
  registered: string; // ISO date string
  last_seen: string; // ISO date string
  sprint_availability?: number;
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
  sprint_availability?: number;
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

export interface SafeLLMUserData {
  uuid: string;
  registered: Date;
  last_seen: Date;
  sprint_availability?: number;
  telegram: {
    username?: string;
    first_name: string;
    last_name?: string;
  };
  trello: {
    id?: string;
  };  
}

export type AnyUserData = UserData | ProjectUserData;

export const userDataToSafeLLMUserData = (userData: AnyUserData): SafeLLMUserData => {
  const legacySprintAvailability = (userData as AnyUserData & { sprintAvailability?: number }).sprintAvailability;

  return {
  uuid: userData.uuid,
  registered: userData.registered instanceof Date ? userData.registered : new Date(userData.registered),
  last_seen: userData.last_seen instanceof Date ? userData.last_seen : new Date(userData.last_seen),
  sprint_availability: userData.sprint_availability ?? legacySprintAvailability,
  telegram: {
    username: userData.telegram.username,
    first_name: userData.telegram.first_name,
    last_name: userData.telegram.last_name,
  },
  trello: {
    id: userData.trello.id,
  },
  };
};

