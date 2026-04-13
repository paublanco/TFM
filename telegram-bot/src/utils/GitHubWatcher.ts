import { env } from '../config/environment';

export interface GitHubWatcherCommit {
  sha: string;
  subject: string;
  comments: string;
  author: {
    login: string | null;
    name: string | null;
    email: string | null;
  };
  committedAt: string;
}

interface GitHubCommitApiResponse {
  sha: string;
  commit?: {
    message?: string;
    author?: {
      name?: string;
      email?: string;
      date?: string;
    };
  };
  author?: {
    login?: string;
  } | null;
}

export class GitHubWatcher {
  private readonly token: string;
  private readonly repositoryFullName: string;
  private readonly perPage: number;
  private readonly apiBaseUrl: string;

  constructor(token: string, repositoryFullName: string, perPage: number = 100) {
    if (!token.trim()) {
      throw new Error('GitHub token is required');
    }

    const normalizedRepositoryFullName = repositoryFullName.trim();
    if (!/^[^/\s]+\/[^/\s]+$/.test(normalizedRepositoryFullName)) {
      throw new Error('repositoryFullName must be in owner/repo format');
    }

    if (!Number.isInteger(perPage) || perPage < 1 || perPage > 100) {
      throw new Error('perPage must be an integer between 1 and 100');
    }

    this.token = token;
    this.repositoryFullName = normalizedRepositoryFullName;
    this.perPage = perPage;
    this.apiBaseUrl = env.GITHUB_API_BASE_URL;
  }

  async getCommits(lastKnownCommitSha: string | null): Promise<GitHubWatcherCommit[]> {
    const normalizedLastKnownSha = lastKnownCommitSha?.trim() || null;
    const collected: GitHubWatcherCommit[] = [];
    let page = 1;

    while (true) {
      const commits = await this.fetchCommitsPage(page);
      if (commits.length === 0) {
        break;
      }

      let shouldStop = false;
      for (const commit of commits) {
        if (normalizedLastKnownSha && commit.sha === normalizedLastKnownSha) {
          shouldStop = true;
          break;
        }

        collected.push(this.mapCommit(commit));
      }

      if (shouldStop || commits.length < this.perPage) {
        break;
      }

      page += 1;
    }

    return collected;
  }

  private async fetchCommitsPage(page: number): Promise<GitHubCommitApiResponse[]> {
    const [owner, repo] = this.repositoryFullName.split('/');
    const url = new URL(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits`,
      this.apiBaseUrl
    );
    url.searchParams.set('per_page', String(this.perPage));
    url.searchParams.set('page', String(page));

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${this.token}`,
        'X-GitHub-Api-Version': '2022-11-28'
      }
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(
        `GitHub API error (${response.status}) while reading commits for repository ${this.repositoryFullName}: ${errorBody}`
      );
    }

    const parsed = (await response.json()) as unknown;
    if (!Array.isArray(parsed)) {
      throw new Error('Unexpected response from GitHub API: expected an array of commits');
    }

    return parsed as GitHubCommitApiResponse[];
  }

  private mapCommit(apiCommit: GitHubCommitApiResponse): GitHubWatcherCommit {
    const rawMessage = apiCommit.commit?.message ?? '';
    const messageLines = rawMessage.split('\n');
    const subject = messageLines[0]?.trim() ?? '';
    const comments = messageLines.slice(1).join('\n').trim();

    return {
      sha: apiCommit.sha,
      subject,
      comments,
      author: {
        login: apiCommit.author?.login ?? null,
        name: apiCommit.commit?.author?.name ?? null,
        email: apiCommit.commit?.author?.email ?? null
      },
      committedAt: apiCommit.commit?.author?.date ?? ''
    };
  }
}