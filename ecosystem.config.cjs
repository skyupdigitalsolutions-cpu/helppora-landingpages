// pm2 (alternative to systemd): npm install -g pm2 && pm2 start ecosystem.config.cjs && pm2 save && pm2 startup
module.exports = {
  apps: [{ name: 'helppora', cwd: './server', script: 'src/index.js', env: { NODE_ENV: 'production' }, max_restarts: 20, restart_delay: 3000, kill_timeout: 15000 }],
};
