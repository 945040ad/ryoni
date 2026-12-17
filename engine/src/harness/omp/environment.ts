// OMP can run in a user session or on an SSH host. Inherit capabilities by
// name so adding a credential to the engine never exports it to every chat.
// LIBEI_SOCKET is how OMP's /computer finds the desktop's input server.
const runtime = [
  "PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "TEMP", "TMP", "TZ", "LANG", "LANGUAGE",
  "LC_ALL", "LC_CTYPE", "LC_MESSAGES", "LC_TIME", "LC_NUMERIC", "LC_COLLATE", "TERM", "COLORTERM", "NO_COLOR",
  "DISPLAY", "WAYLAND_DISPLAY", "LIBEI_SOCKET", "XAUTHORITY", "DBUS_SESSION_BUS_ADDRESS", "XDG_RUNTIME_DIR", "XDG_CURRENT_DESKTOP",
  "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME", "XDG_CONFIG_DIRS", "XDG_DATA_DIRS",
  "XDG_SESSION_TYPE", "SSH_AUTH_SOCK", "SSH_AGENT_PID", "BROWSER", "EDITOR", "VISUAL",
  "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "no_proxy", "all_proxy",
  "SSL_CERT_FILE", "SSL_CERT_DIR", "NODE_EXTRA_CA_CERTS", "REQUESTS_CA_BUNDLE",
  "OMP_PROFILE", "PI_PROFILE", "PI_CODING_AGENT_DIR", "PI_CONFIG_DIR", "OMP_CONFIG_DIR",
  "RTK_DB_PATH", "RTK_TELEMETRY_DISABLED", "RTK_RECALL", "RTK_TEE",
];

const modelProviders = [
  "ANTHROPIC_API_KEY", "ANTHROPIC_OAUTH_TOKEN", "ANTHROPIC_BASE_URL", "OPENAI_API_KEY", "OPENAI_BASE_URL",
  "AZURE_OPENAI_API_KEY", "AZURE_OPENAI_ENDPOINT", "GEMINI_API_KEY", "GOOGLE_API_KEY", "GOOGLE_CLOUD_PROJECT",
  "GOOGLE_CLOUD_LOCATION", "GOOGLE_APPLICATION_CREDENTIALS", "AWS_PROFILE", "AWS_REGION", "AWS_DEFAULT_REGION",
  "OPENROUTER_API_KEY", "MISTRAL_API_KEY", "GROQ_API_KEY", "XAI_API_KEY", "CEREBRAS_API_KEY", "ZAI_API_KEY",
  "DEEPSEEK_API_KEY", "TOGETHER_API_KEY", "FIREWORKS_API_KEY", "MINIMAX_API_KEY", "MOONSHOT_API_KEY",
  "OLLAMA_HOST", "OLLAMA_API_KEY", "HUGGING_FACE_HUB_TOKEN", "COPILOT_GITHUB_TOKEN", "OPENCODE_API_KEY",
  "AI_GATEWAY_API_KEY", "KIMI_API_KEY",
];

export function shellEnvironment(cwd: string, parent = process.env) {
  const env: NodeJS.ProcessEnv = { PWD: cwd };
  for (const key of runtime) {
    if (parent[key] !== undefined) env[key] = parent[key];
  }
  return env;
}

export function providerEnvironment(cwd: string, parent = process.env) {
  const env = shellEnvironment(cwd, parent);
  for (const key of modelProviders) {
    if (parent[key] !== undefined) env[key] = parent[key];
  }
  return env;
}

export function ompEnvironment(cwd = process.cwd(), parent = process.env) {
  const env = providerEnvironment(cwd, parent);
  if (parent.OLLAMA_CLOUD_API_KEY !== undefined) env.OLLAMA_CLOUD_API_KEY = parent.OLLAMA_CLOUD_API_KEY;
  return env;
}
