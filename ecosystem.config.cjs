module.exports = {
  apps: [{
    name: "moltbook-agent",
    script: "npx",
    args: "tsx src/index.ts --once",
    cwd: "/Users/mpatidar/GitHub/Moltbook Agent",
    cron_restart: "0 0,6,12,18 * * *",  // 4 times a day: midnight, 6 AM, noon, 6 PM
    autorestart: false,          // Don't restart after --once exits
    watch: false,
    env: {
      NODE_ENV: "production",
      PATH: process.env.PATH,
    },
    log_date_format: "YYYY-MM-DD HH:mm:ss",
    error_file: "/Users/mpatidar/GitHub/Moltbook Agent/logs/error.log",
    out_file: "/Users/mpatidar/GitHub/Moltbook Agent/logs/output.log",
    merge_logs: true,
  }]
};
