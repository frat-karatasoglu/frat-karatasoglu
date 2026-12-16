// Reads public profile data from the GitHub GraphQL API into profile/data/github.json.
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log('No GITHUB_TOKEN set, skipping the fetch. Cards will use existing or sample data.');
  process.exit(0);
}
const config = JSON.parse(await readFile('profile/config.json', 'utf8'));
const login = config.username;
const endpoint = process.env.GITHUB_GRAPHQL_URL || 'https://api.github.com/graphql';

async function gql(query, variables) {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { authorization: `bearer ${token}`, 'content-type': 'application/json', 'user-agent': login },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.errors) throw new Error(`GitHub API ${res.status}: ${JSON.stringify(body.errors ?? body)}`);
  return body.data;
}

const { user } = await gql(`query($login:String!){ user(login:$login){
  followers{ totalCount }
  pullRequests{ totalCount }
  issues{ totalCount }
  contributionsCollection{
    contributionYears
    contributionCalendar{ totalContributions weeks{ contributionDays{ date contributionCount } } }
  }
} }`, { login });

// The API only counts commits one year at a time.
let commits = 0;
for (const year of user.contributionsCollection.contributionYears) {
  const r = await gql(`query($login:String!,$from:DateTime!,$to:DateTime!){ user(login:$login){
    contributionsCollection(from:$from,to:$to){ totalCommitContributions } } }`,
    { login, from: `${year}-01-01T00:00:00Z`, to: `${year}-12-31T23:59:59Z` });
  commits += r.user.contributionsCollection.totalCommitContributions;
}

const repos = [];
for (let after = null; ;) {
  const r = await gql(`query($login:String!,$after:String){ user(login:$login){
    repositories(first:100,after:$after,ownerAffiliations:OWNER,privacy:PUBLIC){
      pageInfo{ hasNextPage endCursor }
      nodes{ name isFork stargazerCount languages(first:20){ edges{ size node{ name } } } }
    } } }`, { login, after });
  const page = r.user.repositories;
  repos.push(...page.nodes);
  if (!page.pageInfo.hasNextPage) break;
  after = page.pageInfo.endCursor;
}

const { exclude = [], includeForks = [] } = config.languages ?? {};
const sizes = {};
for (const repo of repos) {
  if (repo.isFork && !includeForks.includes(repo.name)) continue;
  for (const { size, node } of repo.languages.edges) {
    if (!exclude.includes(node.name)) sizes[node.name] = (sizes[node.name] ?? 0) + size;
  }
}

const calendar = user.contributionsCollection.contributionCalendar;
await mkdir('profile/data', { recursive: true });
await writeFile('profile/data/github.json', JSON.stringify({
  stats: {
    commits,
    pullRequests: user.pullRequests.totalCount,
    issues: user.issues.totalCount,
    stars: repos.reduce((n, r) => n + r.stargazerCount, 0),
    repos: repos.length,
    followers: user.followers.totalCount,
  },
  languages: sizes,
  calendar: {
    total: calendar.totalContributions,
    days: calendar.weeks.flatMap((w) => w.contributionDays.map((d) => [d.date, d.contributionCount])),
  },
}, null, 1));
console.log(`Fetched ${commits} commits, ${repos.length} repos, ${calendar.totalContributions} contributions in the last year.`);
