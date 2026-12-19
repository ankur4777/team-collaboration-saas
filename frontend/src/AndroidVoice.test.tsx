import {afterEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,render,screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import VoiceNoteRecorder from './VoiceNoteRecorder';
import {nativeVoiceAction} from './androidVoice';
vi.mock('./androidVoice',()=>({nativeRecorderSupported:()=>true,inlineNativeRecorderSupported:()=>true,nativeVoiceAction:vi.fn()}));
afterEach(()=>{cleanup();vi.clearAllMocks();vi.unstubAllGlobals();});
const emit=(id:string,state:string,extra={})=>act(()=>window.dispatchEvent(new CustomEvent('teamworkspace:android-voice',{detail:{id,state,...extra}})));
describe('Android inline recorder',()=>{
 it('starts by tapping, displays recording controls, and stops into a preview file',async()=>{
  const ready=vi.fn(),changed=vi.fn(),user=userEvent.setup();
  vi.stubGlobal('crypto',{randomUUID:()=> '11111111-1111-1111-1111-111111111111'});
  render(<VoiceNoteRecorder onReady={ready} onRecordingChange={changed}/>);
  await user.click(screen.getByRole('button',{name:'Record voice note'}));
  const id=vi.mocked(nativeVoiceAction).mock.calls[0][0];
  expect(nativeVoiceAction).toHaveBeenCalledWith(id,'start');
  emit(id,'started');emit(id,'level',{level:.5});
  expect(screen.getByRole('timer').textContent).toBe('0:00');
  await user.click(screen.getByRole('button',{name:'Stop and preview voice note'}));
  expect(nativeVoiceAction).toHaveBeenCalledWith(id,'stop');expect(ready).not.toHaveBeenCalled();
  emit(id,'ready',{data:btoa('audio')});
  expect(ready).toHaveBeenCalledOnce();expect(ready.mock.calls[0][0].type).toBe('audio/mp4');
  expect(changed).toHaveBeenLastCalledWith(false);
 });
 it('discards without creating a file, and ignores stale events',async()=>{
  const ready=vi.fn(),user=userEvent.setup();
  vi.stubGlobal('crypto',{randomUUID:()=> '22222222-2222-2222-2222-222222222222'});
  render(<VoiceNoteRecorder onReady={ready}/>);
  await user.click(screen.getByRole('button',{name:'Record voice note'}));
  const id=vi.mocked(nativeVoiceAction).mock.calls[0][0];emit(id,'started');
  await user.click(screen.getByRole('button',{name:'Cancel voice recording'}));
  expect(nativeVoiceAction).toHaveBeenCalledWith(id,'cancel');emit(id,'cancelled');emit(id,'ready',{data:btoa('audio')});
  expect(ready).not.toHaveBeenCalled();expect(screen.getByRole('button',{name:'Record voice note'})).toBeTruthy();
 });
});
