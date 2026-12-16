import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('backup_agent', Path(__file__).parents[1] / 'backup_agent.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class BackupAgentTests(unittest.TestCase):
    def agent(self):
        return module.Agent('/tmp/teamworkspace')

    def test_snapshot_stops_and_restarts_only_the_project_api(self):
        agent = self.agent()
        with patch.object(agent, 'manage', side_effect=[{'id':'job','kind':'create'}, {'ok':True,'keep_stopped':False}]) as manage, patch.object(agent, 'command') as command:
            agent.tick()
        self.assertEqual(command.call_args_list[0].args[0], ['stop','-t','45','api'])
        self.assertEqual(command.call_args_list[-1].args[0], ['start','api'])
        self.assertEqual(manage.call_args_list[1].args[0], ['execute','job','--writers-stopped'])

    def test_failed_snapshot_restarts_api(self):
        agent = self.agent()
        with patch.object(agent, 'manage', side_effect=[{'id':'job','kind':'create'}, RuntimeError('failure')]), patch.object(agent, 'command') as command:
            with self.assertRaises(RuntimeError): agent.tick()
        self.assertEqual(command.call_args_list[-1].args[0], ['start','api'])

    def test_interrupted_restore_and_failed_rollback_keep_api_stopped(self):
        for result in [RuntimeError('timeout'), {'ok':False,'keep_stopped':True}]:
            agent = self.agent()
            with patch.object(agent, 'manage', side_effect=[{'id':'job','kind':'restore'}, result]), patch.object(agent, 'command') as command:
                if isinstance(result, Exception):
                    with self.assertRaises(RuntimeError): agent.tick()
                else: agent.tick()
            self.assertNotIn(['start','api'], [call.args[0] for call in command.call_args_list])

    def test_readonly_verification_keeps_api_available(self):
        agent = self.agent()
        with patch.object(agent, 'manage', side_effect=[{'id':'job','kind':'verify'}, {'ok':True,'keep_stopped':False}]), patch.object(agent, 'command') as command:
            agent.tick()
        command.assert_not_called()

    def test_drill_uses_separate_service_credentials_and_removes_test_data(self):
        agent = self.agent()
        with patch.object(agent, 'command', side_effect=[None, {'ok':True}, None]) as command:
            self.assertEqual(agent.drill({'id':'job'}), {'ok':True})
        run = command.call_args_list[1]
        self.assertIn('MYSQL_HOST=recovery-mysql', run.args[0])
        self.assertIn('MYSQL_DATABASE=teamworkspace_recovery', run.args[0])
        self.assertIn('BACKUP_DRILL_MODE=1', run.args[0])
        self.assertEqual(run.kwargs['env']['MYSQL_PASSWORD'], run.kwargs['env']['BACKUP_DRILL_PASSWORD'])
        self.assertEqual(command.call_args_list[-1].args[0], ['rm','-s','-f','-v','recovery-mysql'])

    def test_command_errors_are_saved_only_in_private_operator_log(self):
        import os
        import subprocess
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            agent = module.Agent(tmp, compose=['docker','compose'])
            response = subprocess.CompletedProcess([], 1, stdout='', stderr='internal diagnostic details')
            with patch.object(module.subprocess, 'run', return_value=response), self.assertRaises(RuntimeError) as caught:
                agent.command(['run'])
            self.assertNotIn('diagnostic details', str(caught.exception))
            path = Path(tmp)/'.backup-agent-error.log'
            self.assertEqual(path.read_text(), 'internal diagnostic details')
            self.assertEqual(os.stat(path).st_mode & 0o777, 0o600)
