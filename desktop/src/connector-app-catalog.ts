// Connector catalog and brand assets derived from Orca, MIT. See desktop/licenses/README.md.
export type AppCategory = "Coding" | "Monitoring" | "Documents" | "Mail" | "Sales" | "Google";
export interface ConnectorApp {
  id: string;
  name: string;
  line: string;
  url: string;
  category: string;
  signIn: "browser" | "none";
  variable?: { key: string; label: string; default: string; choices?: readonly { name: string; place: string; value: string }[]; placeholder?: string; hint?: string };
}

export const appCategoryNames: Record<string, AppCategory> = { coding: "Coding", monitoring: "Monitoring", docs: "Documents", mail: "Mail", sales: "Sales", google: "Google" };

export const googleApps = [
  { id: "gmail", name: "Gmail", line: "Find mail and prepare drafts", scopes: ["gmail.readonly", "gmail.compose"] },
  { id: "calendar", name: "Google Calendar", line: "Find meetings and calendar events", scopes: ["calendar.calendarlist.readonly", "calendar.events"] },
  { id: "drive", name: "Google Drive", line: "Find files and folders", scopes: ["drive.readonly", "drive.file"] },
  { id: "docs", name: "Google Docs", line: "Read and edit documents", scopes: ["drive.readonly", "drive.file", "documents"] },
  { id: "sheets", name: "Google Sheets", line: "Read and edit spreadsheets", scopes: ["drive.readonly", "drive.file", "spreadsheets"] },
] as const;

export const connectorApps: readonly ConnectorApp[] = [
  {
    id: 'vercel',
    name: 'Vercel',
    line: 'Check deployments and read their logs',
    url: 'https://mcp.vercel.com',
    signIn: 'browser',
    category: 'coding'
  },
  {
    id: 'sentry',
    name: 'Sentry',
    line: 'Look into errors and the events behind them',
    url: 'https://mcp.sentry.dev/mcp',
    signIn: 'browser',
    category: 'monitoring'
  },
  {
    id: 'datadog',
    name: 'Datadog',
    line: 'Search logs, metrics and monitors',
    url: 'https://mcp.{site}/v1/mcp',
    // The US1-FED and US2-FED sites have no MCP server.
    variable: {
      key: 'site',
      label: 'Datadog site',
      default: 'datadoghq.com',
      choices: [
        { name: 'US1', place: 'US East', value: 'datadoghq.com' },
        { name: 'US3', place: 'US West', value: 'us3.datadoghq.com' },
        { name: 'US5', place: 'US Central', value: 'us5.datadoghq.com' },
        { name: 'EU', place: 'Europe', value: 'datadoghq.eu' },
        { name: 'AP1', place: 'Japan', value: 'ap1.datadoghq.com' },
        { name: 'AP2', place: 'Australia', value: 'ap2.datadoghq.com' },
        { name: 'UK1', place: 'United Kingdom', value: 'uk1.datadoghq.com' }
      ]
    },
    signIn: 'browser',
    category: 'monitoring'
  },
  {
    id: 'posthog',
    name: 'PostHog',
    line: 'Query product analytics and feature flags',
    url: 'https://mcp.posthog.com/mcp',
    signIn: 'browser',
    category: 'monitoring'
  },
  {
    id: 'cloudflare',
    name: 'Cloudflare',
    line: 'Manage Workers, DNS and the rest of an account',
    url: 'https://mcp.cloudflare.com/mcp',
    signIn: 'browser',
    category: 'coding'
  },
  {
    id: 'supabase',
    name: 'Supabase',
    line: 'Query databases and manage projects',
    url: 'https://mcp.supabase.com/mcp',
    signIn: 'browser',
    category: 'coding'
  },
  {
    id: 'neon',
    name: 'Neon',
    line: 'Run SQL and manage Postgres branches',
    url: 'https://mcp.neon.tech/mcp',
    signIn: 'browser',
    category: 'coding'
  },
  {
    id: 'netlify',
    name: 'Netlify',
    line: 'Deploy sites and check their builds',
    url: 'https://mcp.netlify.com/mcp',
    signIn: 'browser',
    category: 'coding'
  },
  {
    id: 'gitlab',
    name: 'GitLab',
    line: 'Read and update issues and merge requests',
    url: 'https://{host}/api/v4/mcp',
    // Self-managed and Dedicated instances serve it at their own host.
    variable: {
      key: 'host',
      label: 'GitLab address (optional)',
      default: 'gitlab.com',
      placeholder: 'gitlab.example.com',
      hint: 'For self-managed or Dedicated. Leave empty for GitLab.com.'
    },
    signIn: 'browser',
    category: 'coding'
  },
  {
    id: 'context7',
    name: 'Context7',
    line: 'Current docs and examples for code libraries',
    url: 'https://mcp.context7.com/mcp',
    signIn: 'none',
    category: 'coding'
  },
  {
    id: 'atlassian',
    name: 'Atlassian',
    line: 'Jira issues and Confluence pages',
    url: 'https://mcp.atlassian.com/v2/mcp',
    signIn: 'browser',
    category: 'docs'
  },
  {
    id: 'notion',
    name: 'Notion',
    line: 'Search, read and edit pages',
    url: 'https://mcp.notion.com/mcp',
    signIn: 'browser',
    category: 'docs'
  },
  {
    id: 'stripe',
    name: 'Stripe',
    line: 'Look up payments, customers and subscriptions',
    url: 'https://mcp.stripe.com',
    signIn: 'browser',
    category: 'sales'
  },
  {
    id: 'clickup',
    name: 'ClickUp',
    line: 'Manage tasks, lists and docs',
    url: 'https://mcp.clickup.com/mcp',
    signIn: 'browser',
    category: 'docs'
  },
  {
    id: 'airtable',
    name: 'Airtable',
    line: 'Query and edit bases, tables and records',
    url: 'https://mcp.airtable.com/mcp',
    signIn: 'browser',
    category: 'docs'
  },
  {
    id: 'todoist',
    name: 'Todoist',
    line: 'Add, sort and complete tasks',
    url: 'https://ai.todoist.net/mcp',
    signIn: 'browser',
    category: 'docs'
  },
  {
    id: 'zapier',
    name: 'Zapier',
    line: 'Run actions in the apps you set up in Zapier',
    url: 'https://mcp.zapier.com/api/v1/connect',
    signIn: 'browser',
    category: 'docs'
  },
  {
    id: 'granola',
    name: 'Granola',
    line: 'Search meeting notes and transcripts',
    url: 'https://mcp.granola.ai/mcp',
    signIn: 'browser',
    category: 'mail'
  },
  {
    id: 'intercom',
    name: 'Intercom',
    line: 'Search conversations, contacts and articles',
    url: 'https://mcp.{site}/mcp',
    // Australia-hosted workspaces have no MCP server yet.
    variable: {
      key: 'site',
      label: 'Intercom region',
      default: 'intercom.com',
      choices: [
        { name: 'US', place: 'United States', value: 'intercom.com' },
        { name: 'EU', place: 'Europe', value: 'eu.intercom.com' }
      ]
    },
    signIn: 'browser',
    category: 'sales'
  }
]

export const composioApps: readonly { slug: string; name: string; line: string }[] = [
  { slug: 'outlook', name: 'Outlook', line: 'Mail, calendar and contacts' },
  { slug: 'microsoft_teams', name: 'Teams', line: 'Chats, channels and meetings' },
  { slug: 'hubspot', name: 'HubSpot', line: 'Contacts, companies, deals and tickets' },
  { slug: 'salesforce', name: 'Salesforce', line: 'Accounts, leads and opportunities' },
  { slug: 'asana', name: 'Asana', line: 'Tasks, projects and comments' },
  { slug: 'zendesk', name: 'Zendesk', line: 'Tickets, users and help center articles' },
  { slug: 'figma', name: 'Figma', line: 'Files, comments and components' },
  { slug: 'dropbox', name: 'Dropbox', line: 'Files and folders' },
  { slug: 'one_drive', name: 'OneDrive', line: 'Files and folders' },
  { slug: 'monday', name: 'Monday', line: 'Boards, items and updates' },
  { slug: 'zoom', name: 'Zoom', line: 'Meetings, recordings and transcripts' },
  { slug: 'calendly', name: 'Calendly', line: 'Events, invitees and booking links' },
  { slug: 'trello', name: 'Trello', line: 'Boards, lists and cards' },
  { slug: 'box', name: 'Box', line: 'Files and folders' },
  { slug: 'miro', name: 'Miro', line: 'Boards, sticky notes and frames' },
  { slug: 'reddit', name: 'Reddit', line: 'Posts, comments and subreddits' }
]
