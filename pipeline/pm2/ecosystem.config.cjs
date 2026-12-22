// pm2 setup of the production backend (copied to /home/app/ecosystem.config.cjs).
//
// Cluster mode, even with one instance, so a deploy can use `pm2 reload`:
// pm2 starts the new process, waits until it listens on the port, then sends
// SIGINT to the old one (which finishes its open requests). Requests keep
// being answered the whole time. `pm2 restart` would stop the old process
// first and cause downtime, so deploys use reload:
//
//   pm2 reload /home/app/ecosystem.config.cjs --update-env
//
// During a reload both processes run for a few seconds, so a cron job due in
// that exact window could run twice.
module.exports = {
  apps: [
    {
      name: "ktm-backend",
      script: "/home/app/backend/dist/server.js",
      cwd: "/home/app",
      exec_mode: "cluster",
      instances: 1,
      // the new process counts as up once it listens; boot takes a few
      // seconds (database, redis, indexes), allow plenty
      listen_timeout: 180000,
      // time the old process gets to finish open requests after SIGINT
      kill_timeout: 10000,
    },
  ],
};
