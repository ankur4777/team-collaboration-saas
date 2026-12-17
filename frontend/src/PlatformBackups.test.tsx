import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,render,screen,waitFor,within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PlatformBackups from './PlatformBackups';
import {api,type BackupControl,type BackupRecord} from './api';
vi.mock('./api',()=>({api:{platformBackups:vi.fn(),backupControl:vi.fn(),saveBackupPolicy:vi.fn(),requestBackup:vi.fn(),requestBulkBackupDelete:vi.fn()}}));
const id='a'.repeat(32);
const record:BackupRecord={id,created_at:'2026-12-16T06:00:00Z',engine:'mysql',status:'complete',size_bytes:1048576,verified_at:'2026-12-16T06:01:00Z',format_version:2,recovery_test:{status:'passed',tested_at:'2026-12-16T06:02:00Z',tables_checked:50,rows_checked:250,uploads_checked:12}};
const state:BackupControl={policy:{enabled:false,frequency:'daily',time:'02:00',timezone:'Asia/Kolkata',weekday:6,retention_days:14,keep_count:3},worker:{online:true},next_run:null,jobs:[],offsite:{configured:false,ready:false,encryption_ready:false,provider:'S3-compatible',destination:''}};
afterEach(()=>{cleanup();vi.clearAllMocks();});
beforeEach(()=>{vi.spyOn(Date,'now').mockReturnValue(Date.parse('2026-12-16T07:00:00Z'));vi.mocked(api.platformBackups).mockResolvedValue({items:[record],total:1,page:1,page_size:25});vi.mocked(api.backupControl).mockResolvedValue(structuredClone(state));vi.mocked(api.requestBackup).mockImplementation(async(kind,backup_id)=>({id:'job',kind,backup_id:backup_id||null,actor:'admin',status:'queued',created_at:new Date().toISOString(),started_at:null,finished_at:null,message:'',result:null}));});
describe('Backup controls',()=>{
 it('clearly separates full platform backups from individual organizations without a company column',async()=>{
  render(<PlatformBackups/>);await screen.findByText('All Organizations Backup History');
  expect(screen.getByRole('button',{name:'All Organizations Backup'})).toBeTruthy();
  expect(screen.getByRole('button',{name:'Individual Organization Backup'})).toBeTruthy();
  expect(screen.queryByRole('columnheader',{name:'Company'})).toBeNull();
  expect(screen.queryByRole('columnheader',{name:'Organization'})).toBeNull();
 });
 it('disables job actions while the server agent is offline',async()=>{
  vi.mocked(api.backupControl).mockResolvedValue({...state,worker:{online:false}});render(<PlatformBackups/>);
  await screen.findByText(/Backup agent is offline/);
  expect(screen.queryByRole('columnheader',{name:'Off-site'})).toBeNull();
  expect((screen.getByRole('button',{name:'Create all organizations backup'}) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button',{name:'Test recovery'}) as HTMLButtonElement).disabled).toBe(true);
 });
 it('requires outage acknowledgement before requesting a snapshot',async()=>{
  const user=userEvent.setup();render(<PlatformBackups/>);await screen.findByText('All Organizations Backup History');
  await user.click(screen.getByRole('button',{name:'Create all organizations backup'}));const dialog=screen.getByRole('dialog');
  expect((within(dialog).getByRole('button',{name:'Create all organizations backup'}) as HTMLButtonElement).disabled).toBe(true);
  await user.click(within(dialog).getByRole('checkbox'));await user.click(within(dialog).getByRole('button',{name:'Create all organizations backup'}));
  await waitFor(()=>expect(api.requestBackup).toHaveBeenCalledWith('create',undefined,'',''));
  expect(screen.queryByRole('dialog')).toBeNull();expect(screen.getByRole('status').textContent).toContain('requested');
 });
 it('requires password, exact backup ID and acknowledgement before restore',async()=>{
  const user=userEvent.setup();render(<PlatformBackups/>);await screen.findByText('All Organizations Backup History');await user.click(screen.getByRole('button',{name:'Restore'}));
  const dialog=screen.getByRole('dialog');const submit=within(dialog).getByRole('button',{name:'Restore backup'});
  await user.click(within(dialog).getByRole('checkbox'));await user.type(within(dialog).getByLabelText('Current Super Admin password'),'Password123!');
  await user.type(within(dialog).getByLabelText('Type RESTORE followed by the backup ID'),'wrong');expect((submit as HTMLButtonElement).disabled).toBe(true);
  await user.clear(within(dialog).getByLabelText('Type RESTORE followed by the backup ID'));await user.type(within(dialog).getByLabelText('Type RESTORE followed by the backup ID'),'RESTORE '+id);await user.click(submit);
  await waitFor(()=>expect(api.requestBackup).toHaveBeenCalledWith('restore',id,'Password123!','RESTORE '+id));
  expect(document.querySelector('input[type=password]')).toBeNull();
 });
 it('disables all other actions while backups are selected and restores them after deselection',async()=>{
  const user=userEvent.setup(),second={...record,id:'b'.repeat(32)};
  vi.mocked(api.platformBackups).mockResolvedValue({items:[record,second],total:2,page:1,page_size:25});
  render(<PlatformBackups/>);await screen.findByRole('link',{name:'Download backup '+id});
  const first=screen.getByRole('checkbox',{name:'Select backup '+id});
  const all=screen.getByRole('checkbox',{name:'Select all backups on this page'});
  await user.click(first);
  expect((screen.getByRole('button',{name:'Delete Selected (1)'}) as HTMLButtonElement).disabled).toBe(false);
  await user.click(all);
  expect((screen.getByRole('button',{name:'Delete Selected (2)'}) as HTMLButtonElement).disabled).toBe(false);
  for(const name of ['Download backup '+id,'Download backup '+second.id,'Verify','Test recovery','Restore','Delete','Create all organizations backup','Refresh','Activity','Schedule & retention']){
   for(const button of screen.getAllByRole('button',{name}))expect((button as HTMLButtonElement).disabled).toBe(true);
  }
  expect(screen.queryByRole('link',{name:'Download backup '+id})).toBeNull();
  await user.click(all);
  expect((screen.getByRole('button',{name:'Delete Selected (0)'}) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByRole('link',{name:'Download backup '+id})).toBeTruthy();
  for(const name of ['Verify','Test recovery','Restore','Delete','Create all organizations backup','Refresh','Activity','Schedule & retention']){
   for(const button of screen.getAllByRole('button',{name}))expect((button as HTMLButtonElement).disabled).toBe(false);
  }
 });
 it('selects multiple backups and confirms bulk deletion',async()=>{
  const user=userEvent.setup(),second={...record,id:'b'.repeat(32)};
  vi.mocked(api.platformBackups).mockResolvedValue({items:[record,second],total:2,page:1,page_size:25});
  vi.mocked(api.requestBulkBackupDelete).mockResolvedValue({id:'bulk-job',kind:'delete_many',backup_id:null,backup_ids:[id,second.id],actor:'admin',status:'queued',created_at:new Date().toISOString(),started_at:null,finished_at:null,message:'',result:null});
  render(<PlatformBackups/>);await screen.findByText('All Organizations Backup History');
  await user.click(screen.getByRole('checkbox',{name:'Select all backups on this page'}));
  await user.click(screen.getByRole('button',{name:'Delete Selected (2)'}));
  const dialog=screen.getByRole('dialog'),submit=within(dialog).getByRole('button',{name:'Delete selected backups'});
  expect((submit as HTMLButtonElement).disabled).toBe(true);
  await user.click(within(dialog).getByRole('checkbox'));await user.click(submit);
  await waitFor(()=>expect(api.requestBulkBackupDelete).toHaveBeenCalledWith([id,second.id]));
 });
 it('requires confirmation before queueing permanent deletion',async()=>{
  const user=userEvent.setup();render(<PlatformBackups/>);await screen.findByText('All Organizations Backup History');
  await user.click(screen.getByRole('button',{name:'Delete'}));
  const dialog=screen.getByRole('dialog'),submit=within(dialog).getByRole('button',{name:'Delete backup'});
  expect((submit as HTMLButtonElement).disabled).toBe(true);
  await user.click(within(dialog).getByRole('checkbox'));await user.click(submit);
  await waitFor(()=>expect(api.requestBackup).toHaveBeenCalledWith('delete',id,'','DELETE '+id));
  expect(screen.queryByRole('dialog')).toBeNull();
 });
 it('saves daily and weekly settings',async()=>{
  const user=userEvent.setup();render(<PlatformBackups/>);await screen.findByText('All Organizations Backup History');await user.click(screen.getByRole('button',{name:'Schedule & retention'}));
  await user.click(screen.getByRole('checkbox',{name:'Enable schedule'}));await user.selectOptions(screen.getByLabelText('Frequency'),'weekly');await user.selectOptions(screen.getByLabelText('Day'),'0');
  vi.mocked(api.saveBackupPolicy).mockImplementation(async value=>value);await user.click(screen.getByRole('button',{name:'Save schedule'}));
  expect(screen.queryByLabelText('Timezone')).toBeNull();
  await waitFor(()=>expect(api.saveBackupPolicy).toHaveBeenCalledWith({...state.policy,enabled:true,frequency:'weekly',weekday:0,timezone:Intl.DateTimeFormat().resolvedOptions().timeZone}));
  expect(screen.queryByText('Encrypted off-site storage')).toBeNull();
 });
 it('restores focus and closes the confirmation on Escape',async()=>{
  const user=userEvent.setup();render(<PlatformBackups/>);await screen.findByText('All Organizations Backup History');const trigger=screen.getByRole('button',{name:'Verify'});await user.click(trigger);await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull();expect(document.activeElement).toBe(trigger);
 });
 it('blocks restore until a successful recovery drill exists',async()=>{
  vi.mocked(api.platformBackups).mockResolvedValue({items:[{...record,recovery_test:null}],total:1,page:1,page_size:25});render(<PlatformBackups/>);await screen.findByText('All Organizations Backup History');
  expect((screen.getByRole('button',{name:'Restore'}) as HTMLButtonElement).disabled).toBe(true);
 });
});
