#!/usr/bin/env python3
"""Run on the Docker host. The web/API containers never receive the Docker socket."""
import argparse
import fcntl
import json
import logging
import os
from pathlib import Path
import secrets
import signal
import subprocess
import threading
import time

log = logging.getLogger('teamworkspace.backup')


class Agent:
    def __init__(self, project, compose=None):
        self.project = Path(project).resolve()
        self.compose = compose or ['docker', 'compose', '--project-directory', str(self.project),
                                   '-f', str(self.project / 'docker-compose.yml'), '--profile', 'backup']

    def command(self, args, *, env=None, timeout=7500, json_output=False):
        process = subprocess.run([*self.compose, *args], cwd=self.project, env=env, text=True,
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout)
        if process.stderr.strip():
            # Detailed diagnostics stay in a private operator file, outside web responses.
            error_path = self.project / '.backup-agent-error.log'
            handle = os.open(error_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(handle, 'w') as output:
                output.write(process.stderr[-16384:])
            os.chmod(error_path, 0o600)
        if process.returncode:
            log.error('Backup command failed (exit %s); inspect .backup-agent-error.log', process.returncode)
            raise RuntimeError('Backup worker command failed')
        return json.loads(process.stdout.strip() or 'null') if json_output else None

    def manage(self, args, **kwargs):
        return self.command(['run', '--rm', '--no-deps', '-T', 'backup', 'python', 'manage.py', 'platform_backup', *args],
                            json_output=True, **kwargs)

    def drill(self, job):
        env = {**os.environ, 'BACKUP_DRILL_PASSWORD': secrets.token_urlsafe(32)}
        try:
            self.command(['up', '-d', '--wait', '--wait-timeout', '180', 'recovery-mysql'], env=env, timeout=210)
            run_env = {**env, 'MYSQL_PASSWORD': env['BACKUP_DRILL_PASSWORD']}
            return self.command(['run', '--rm', '--no-deps', '-T', '-e', 'MYSQL_HOST=recovery-mysql',
                                 '-e', 'MYSQL_DATABASE=teamworkspace_recovery', '-e', 'MYSQL_USER=recovery',
                                 '-e', 'MYSQL_PASSWORD', '-e', 'DB_ENGINE=mysql', '-e', 'BACKUP_DRILL_MODE=1',
                                 'backup', 'python', 'manage.py', 'platform_backup', 'execute', job['id']],
                                env=run_env, json_output=True)
        finally:
            # Remove only the isolated recovery service and its temporary data.
            self.command(['rm', '-s', '-f', '-v', 'recovery-mysql'], env=env, timeout=180)

    def tick(self):
        job = self.manage(['claim'], timeout=120)
        if not job:
            return
        pulse_stop = threading.Event()
        def pulse():
            while not pulse_stop.wait(30):
                try:
                    self.manage(['heartbeat'], timeout=60)
                except Exception:
                    log.warning('Could not update backup agent heartbeat')
        pulse_thread = threading.Thread(target=pulse, daemon=True)
        pulse_thread.start()
        stopped = False
        keep_stopped = False
        try:
            if job['kind'] in ('create', 'restore', 'company_create', 'company_drill', 'company_restore'):
                self.command(['stop', '-t', '45', 'api'], timeout=90)
                stopped = True
            result = self.drill(job) if job['kind'] == 'drill' else self.manage(
                ['execute', job['id'], *(['--writers-stopped'] if stopped else [])])
            keep_stopped = result.get('keep_stopped', False)
            log.info('Backup operation %s %s', job['kind'], 'completed' if result.get('ok') else 'failed')
            if keep_stopped:
                log.critical('API remains stopped: inspect the safety backup and recover manually')
        except Exception:
            # On an interrupted restore the database state is unknown. Fail closed.
            keep_stopped = job['kind'] in ('restore', 'company_restore')
            log.exception('Backup agent operation failed; job %s needs operator attention', job['id'])
            raise
        finally:
            pulse_stop.set()
            pulse_thread.join(timeout=65)
            if stopped and not keep_stopped:
                self.command(['start', 'api'], timeout=120)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--project-dir', required=True)
    parser.add_argument('--once', action='store_true')
    options = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(message)s')
    project = Path(options.project_dir).resolve()
    if not (project / 'docker-compose.yml').is_file():
        parser.error('Project directory must contain docker-compose.yml')
    stop = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    # Prevent two agents for the same deployment, including manual invocations.
    with (project / '.backup-agent.lock').open('a') as handle:
        try:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            parser.error('A backup agent already runs for this project')
        agent = Agent(project)
        next_billing_tick = 0.0
        while not stop.is_set():
            try:
                agent.tick()
                # Run inside the API container only while it is available; never alongside backup/restore.
                if time.monotonic() >= next_billing_tick and not options.once:
                    next_billing_tick = time.monotonic() + 300
                    try:
                        agent.command(['exec', '-T', 'api', 'python', 'manage.py', 'billing_tick'], timeout=240)
                    except Exception:
                        log.warning('Billing scheduler did not finish; next scheduled poll will retry')
            except Exception:
                log.error('Worker will retry its control poll; running jobs are never automatically replayed')
            if options.once:
                break
            stop.wait(15)


if __name__ == '__main__':
    main()
