# Deployment

How hnshowcase.com runs, and what you need to run your own copy. Development setup is in [development.md](development.md).

## Build and start

```bash
cd app
npm run build
PORT=3333 npm start -- --hostname 127.0.0.1
```

The site listens on `127.0.0.1` only; a reverse proxy ([`deploy/Caddyfile`](../deploy/Caddyfile)) is the one way in. `next start` takes its address from `--hostname` and ignores a `HOSTNAME` variable, so without the flag it listens on every address.

Uses the path-portable root [`ecosystem.config.js`](../ecosystem.config.js) for PM2. The compatibility file under [`deploy/`](../deploy/) re-exports that canonical configuration. Production should run the screenshot worker as an unprivileged user and deny private/link-local destinations at the worker network boundary in addition to the application URL guard.

## Scheduled jobs

Ingestion, the search-index rebuild, the health check and the backup run from cron through [`deploy/cron.sh`](../deploy/cron.sh); the worker runs all the time under PM2.

```cron
*/30 * * * *  /path/to/deploy/cron.sh ingest
0 3 * * *     /path/to/deploy/cron.sh fts
20,50 * * * * /path/to/deploy/cron.sh health
40 3 * * *    /path/to/deploy/cron.sh backup
```

## Logs

PM2 keeps each process's output in `~/.pm2/logs/`, and the cron script appends to `logs/` in the repository root. PM2 writes the date, time and UTC offset in front of every worker line (`log_date_format` in the PM2 configuration), and the cron script starts each ingest and index-rebuild run with a dated `[cron]` line. [`deploy/logrotate.conf`](../deploy/logrotate.conf) rotates all of these logs once a month, or sooner when one passes 50 MB, and keeps 12 compressed copies; its first lines say how to install it.

## Health check

Nothing in PM2 or on the site shows when ingest or analysis stops, so `deploy/cron.sh health` checks every half hour and writes one line to `logs/health.log`. It reports a problem when at least 8 of the 10 newest posts older than two hours have no verdict, or when no new post has arrived for six hours. To get an email, create a check at [Healthchecks.io](https://healthchecks.io) or a compatible service, with a period of 30 minutes and a grace time of 1 hour, and put its ping address in `HEALTH_PING_URL`. The service then mails you when the check reports a problem and when the reports stop coming, which also covers the server being down.

## Worker watchdog

The worker has a watchdog on a second thread (`src/lib/task-watchdog.ts`). A page can stop the worker dead inside one task, with PM2 still showing it online, so before each task the worker writes down how long that task may take; when a task runs past its limit the watchdog kills the process, PM2 starts a fresh worker, and the stuck task goes back to the queue until it runs out of attempts. Each kill leaves one line in `logs/worker-watchdog.log`.

## Backups

`deploy/cron.sh backup` writes a compressed snapshot of the database to `app/data/backups` every night and keeps the newest seven, with one line per run in `logs/backup.log`. It uses SQLite's own backup, so the site and the worker keep running, and it checks the copy before packing it; at 38,000 posts a snapshot is about 100 MB and takes 15 seconds. The snapshots sit on the same disk as the database: they cover a bad migration, a wrong bulk update or a damaged file, not the loss of the disk, so copy the folder somewhere else as well. To restore one, stop the site and the worker, unpack it over the database with `gunzip -c app/data/backups/showhn-<day>.db.gz > app/data/showhn.db`, delete `showhn.db-wal` and `showhn.db-shm` if they exist, and start both again.
